using Microsoft.JSInterop;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.RegularExpressions;

namespace TruckTracker;

public sealed record Truck(string TruckNumber, string PartnerName, string PartnerNumber,
    string DriverName, string DriverNumber, string VehicleType)
{
    public Guid Id { get; init; }
    public Guid OwnerId { get; init; }
    public string CreatedBy { get; init; } = "";

    public static readonly string[] Labels = ["Truck number", "Partner name", "Partner number", "Driver name", "Driver number", "Vehicle type"];
    public static readonly IReadOnlyList<int> VisibleFields = [0, 1, 2, 3, 4, 5];
    public static readonly IReadOnlyList<string> VehicleTypes = ["20 FEET", "22 FEET", "24 FEET", "32 MXL", "32 SXL"];
    public string[] Values => [TruckNumber, PartnerName, PartnerNumber, DriverName, DriverNumber, VehicleType];

    public static Truck From(string[] fields) => new(fields[0].Trim().ToUpperInvariant(), fields[1].Trim().ToUpperInvariant(),
        fields[2].Trim().ToUpperInvariant(), fields[3].Trim().ToUpperInvariant(), fields[4].Trim().ToUpperInvariant(), fields[5].Trim().ToUpperInvariant());

    public static string Key(string text) => Regex.Replace(text.ToLowerInvariant(), @"[^\p{L}\p{N}]", "");
}

public sealed record Customer(string TransportName, string CustomerName, string CustomerNumber)
{
    public Guid Id { get; init; }
    public Guid OwnerId { get; init; }
    public string CreatedBy { get; init; } = "";
    public static readonly IReadOnlyList<string> Labels = ["Transport name", "Customer name", "Customer number"];

    public string[] Values => [TransportName, CustomerName, CustomerNumber];
    public static Customer From(string[] fields) => new(fields[0].Trim().ToUpperInvariant(),
        fields[1].Trim().ToUpperInvariant(), fields[2].Trim());
}

public sealed class SessionEndedException(string message) : InvalidOperationException(message);

public sealed class TruckStore(HttpClient client, IConfiguration configuration, IJSRuntime js)
{
    private string? token;
    private bool signingIn;
    public Guid? UserId { get; private set; }
    public string Username { get; private set; } = "";
    public bool Configured => Uri.TryCreate(configuration["Supabase:Url"], UriKind.Absolute, out var url)
        && url.Scheme == "https" && !string.IsNullOrWhiteSpace(configuration["Supabase:PublishableKey"]);
    public bool SignedIn => token is not null && !signingIn;
    private static readonly System.Text.Json.JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.SnakeCaseLower
    };

    private sealed record StoredSession(string? Access, Guid? UserId, bool Retry);

    public async Task Restore()
    {
        if (!Configured) return;
        await js.InvokeVoidAsync("truckSession.configure", configuration["Supabase:Url"], configuration["Supabase:PublishableKey"]);
        Username = "";
        if (!await Acquire()) return;
        await CheckMembership();
        // Restore the label from the authenticated account without storing a separate username.
        using var response = await Send(HttpMethod.Get, "auth/v1/user");
        var account = await response.Content.ReadFromJsonAsync<Account>(Json);
        if (account?.Id == UserId && account?.Email is string email)
            Username = LoginName(email);
    }

    private static string LoginName(string email)
    {
        var name = email.Split('@', 2)[0].Trim();
        return name.Length == 0 ? "" : char.ToUpperInvariant(name[0]) + name[1..];
    }

    private async Task<bool> Acquire(string? rejected = null)
    {
        var session = await js.InvokeAsync<StoredSession?>("truckSession.acquire", UserId, rejected);
        if (session?.Retry == true)
            throw new InvalidOperationException("Could not renew your session. Check your connection and retry.");
        token = session?.Access;
        UserId = session?.UserId;
        if (token is null) Username = "";
        return token is not null;
    }

    private async Task CheckMembership()
    {
        using var approval = await Send(HttpMethod.Post, "rest/v1/rpc/trucktracker_is_member", new { });
        if (!await approval.Content.ReadFromJsonAsync<bool>())
        {
            await SignOut();
            throw new SessionEndedException("This account is not enabled for TruckTracker.");
        }
    }

    public async Task SignIn(string username, string password)
    {
        signingIn = true;
        try
        {
            using var response = await Send(HttpMethod.Post, "auth/v1/token?grant_type=password",
                new { email = username.Trim().ToLowerInvariant() + "@users.trucktracker.invalid", password });
            var session = await response.Content.ReadFromJsonAsync<Session>(Json)
                ?? throw new InvalidOperationException("Sign-in returned an empty session.");
            token = session.AccessToken;
            UserId = session.User.Id;
            await CheckMembership();
            await js.InvokeVoidAsync("truckSession.save", token, session.RefreshToken, UserId, session.ExpiresIn);
            Username = LoginName(session.User.Email ?? username);
        }
        catch
        {
            token = null;
            UserId = null;
            Username = "";
            throw;
        }
        finally { signingIn = false; }
    }

    public async Task SignOut()
    {
        var id = UserId;
        token = null;
        UserId = null;
        Username = "";
        await js.InvokeVoidAsync("truckSession.clear", id);
    }

    public Task<List<Truck>> Read() => ReadRows<Truck>(
        "trucktracker_trucks?select=id,owner_id,created_by,truck_number,partner_name,partner_number,driver_name,driver_number,vehicle_type&order=truck_number,id");

    public Task<List<Trip>> ReadTrips() => ReadRows<Trip>(
        "trucktracker_trips?select=*&order=trip_date.desc,trip_id");

    public async Task<Trip> SaveTrip(Trip trip, Guid? id = null)
    {
        using var response = await Send(id.HasValue ? HttpMethod.Patch : HttpMethod.Post,
            "rest/v1/trucktracker_trips" + (id.HasValue ? $"?id=eq.{id}" : ""),
            new { trip.TripId, trip.TripDate, trip.Customer, trip.VehicleNumber, trip.PartnerName,
                trip.Source, trip.Destination, trip.Advance, trip.Balance, trip.TripRate }, returnRows: true);
        var rows = await response.Content.ReadFromJsonAsync<List<Trip>>(Json);
        return rows?.SingleOrDefault()
            ?? throw new InvalidOperationException("Could not save this trip. Reload the register and try again.");
    }

    public Task<List<Customer>> ReadCustomers() => ReadRows<Customer>(
        "trucktracker_customers?select=id,owner_id,created_by,transport_name,customer_name,customer_number&order=customer_name,id");

    private async Task<List<T>> ReadRows<T>(string query)
    {
        const int pageSize = 500;
        var rows = new List<T>();
        for (var offset = 0; ; offset += pageSize)
        {
            using var response = await Send(HttpMethod.Get,
                $"rest/v1/{query}&limit={pageSize}&offset={offset}");
            var page = await response.Content.ReadFromJsonAsync<List<T>>(Json) ?? [];
            rows.AddRange(page);
            if (page.Count < pageSize) return rows;
        }
    }

    public async Task<List<Truck>> Save(IEnumerable<Truck> trucks)
    {
        var rows = trucks.Select(row => new { row.TruckNumber, row.PartnerName,
            row.PartnerNumber, row.DriverName, row.DriverNumber, row.VehicleType }).ToArray();
        using var response = await Send(HttpMethod.Post, "rest/v1/trucktracker_trucks", rows, returnRows: true);
        return await response.Content.ReadFromJsonAsync<List<Truck>>(Json)
            ?? throw new InvalidOperationException("Reload the register to see the saved trucks.");
    }

    public async Task<Customer> SaveCustomer(Customer customer)
    {
        using var response = await Send(HttpMethod.Post, "rest/v1/trucktracker_customers",
            new { customer.TransportName, customer.CustomerName, customer.CustomerNumber }, returnRows: true);
        var rows = await response.Content.ReadFromJsonAsync<List<Customer>>(Json);
        return rows?.SingleOrDefault()
            ?? throw new InvalidOperationException("Reload the customer register to see the saved customer.");
    }

    public async Task<Customer> UpdateCustomer(Guid id, Customer customer)
    {
        using var response = await Send(HttpMethod.Patch, $"rest/v1/trucktracker_customers?id=eq.{id}",
            new { customer.TransportName, customer.CustomerName, customer.CustomerNumber }, returnRows: true);
        var rows = await response.Content.ReadFromJsonAsync<List<Customer>>(Json);
        return rows?.SingleOrDefault()
            ?? throw new InvalidOperationException("This customer could not be updated. Reload the register and try again.");
    }

    public async Task<Truck> Update(Guid id, Truck row)
    {
        using var response = await Send(HttpMethod.Patch, $"rest/v1/trucktracker_trucks?id=eq.{id}",
            new { row.TruckNumber, row.PartnerName, row.PartnerNumber, row.DriverName, row.DriverNumber, row.VehicleType }, returnRows: true);
        var updated = await response.Content.ReadFromJsonAsync<List<Truck>>(Json);
        return updated?.SingleOrDefault()
            ?? throw new InvalidOperationException("This truck could not be updated. Reload the register and try again.");
    }

    private async Task<HttpResponseMessage> Send(HttpMethod method, string path, object? body = null, bool returnRows = false)
    {
        if (!signingIn && (!SignedIn || !await Acquire()))
            throw new SessionEndedException("Your session ended. Sign in again.");
        var access = token;
        var response = await Request(method, path, body, returnRows, access);
        if (!signingIn && response.StatusCode == System.Net.HttpStatusCode.Unauthorized)
        {
            response.Dispose();
            if (!await Acquire(access)) throw new SessionEndedException("Your session ended. Sign in again.");
            response = await Request(method, path, body, returnRows, token);
        }
        return await CheckResponse(response, path);
    }

    private async Task<HttpResponseMessage> Request(HttpMethod method, string path, object? body, bool returnRows, string? access)
    {
        using var request = new HttpRequestMessage(method, $"{configuration["Supabase:Url"]?.TrimEnd('/')}/{path}");
        request.Headers.Add("apikey", configuration["Supabase:PublishableKey"]);
        if (access is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", access);
        if (returnRows) request.Headers.Add("Prefer", "return=representation");
        if (body is not null) request.Content = JsonContent.Create(body, options: Json);
        return await client.SendAsync(request);
    }

    private static async Task<HttpResponseMessage> CheckResponse(HttpResponseMessage response, string path)
    {
        if (response.IsSuccessStatusCode) return response;
        using var failedResponse = response;
        var status = (int)response.StatusCode;
        var failure = await ReadFailure(response);
        throw new InvalidOperationException(status switch
        {
            400 when path.StartsWith("auth/") => "Check your username and password.",
            400 when failure?.Code == "23514" &&
                failure.Message?.Contains("trucktracker_trucks_check", StringComparison.Ordinal) == true =>
                "The database still requires Driver Name. Apply Database/002_optional_driver_name.sql in the TruckTracker Supabase SQL Editor.",
            400 when failure?.Code == "23514" =>
                "Check that all fields are filled, distinct, and at most 160 characters.",
            404 when path.StartsWith("rest/v1/trucktracker_trips") =>
                "Apply Database/012_trips.sql to enable the trip register.",
            409 when path.StartsWith("rest/v1/trucktracker_trips") => "This trip ID already exists.",
            404 when failure?.Code is "PGRST202" or "PGRST205" =>
                "Apply Database/004_customers_and_creators.sql to enable the team register.",
            400 when !string.IsNullOrWhiteSpace(failure?.Code) =>
                $"Supabase rejected the request (HTTP {status}, code {failure.Code}).",
            401 => "Your session expired. Sign out and sign in again.",
            403 => "Your account does not have access.",
            409 when failure?.Message?.Contains("trucktracker_shared_unique_number", StringComparison.Ordinal) == true =>
                "This database still limits each truck to one driver. Apply Database/008_truck_drivers.sql.",
            409 when failure?.Message?.Contains("trucktracker_unique_assignment", StringComparison.Ordinal) == true =>
                "Apply Database/009_vehicle_type_duplicates.sql to save different vehicle types for the same truck and driver.",
            409 => "This record already exists. Refresh the register and try again.",
            _ => $"Supabase could not complete the request (HTTP {status})."
        });
    }

    private static async Task<ApiFailure?> ReadFailure(HttpResponseMessage response)
    {
        try
        {
            return await response.Content.ReadFromJsonAsync<ApiFailure>(Json);
        }
        catch (System.Text.Json.JsonException)
        {
            return null;
        }
        catch (NotSupportedException)
        {
            return null;
        }
    }

    private sealed record ApiFailure(string? Code, string? Message);
    private sealed record Session(string AccessToken, string RefreshToken, int ExpiresIn, Account User);
    private sealed record Account(Guid Id, string? Email);
}
