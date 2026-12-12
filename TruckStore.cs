using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.RegularExpressions;

namespace TruckTracker;

public sealed record Truck(string TruckNumber, string PartnerName, string PartnerNumber,
    string DriverName, string DriverNumber, string VehicleType)
{
    public Guid Id { get; init; }

    public static readonly string[] Labels = ["Truck number", "Partner name", "Partner number", "Driver name", "Driver number", "Vehicle type"];
    public static readonly IReadOnlyList<int> VisibleFields = [0, 1, 2, 4, 5];
    public static readonly IReadOnlyList<string> VehicleTypes = ["20 FEET", "22 FEET", "24 FEET", "32 MXL", "32 SXL"];
    public string[] Values => [TruckNumber, PartnerName, PartnerNumber, DriverName, DriverNumber, VehicleType];

    public static Truck From(string[] fields) => new(fields[0].Trim().ToUpperInvariant(), fields[1].Trim().ToUpperInvariant(),
        fields[2].Trim().ToUpperInvariant(), "", fields[4].Trim().ToUpperInvariant(), fields[5].Trim().ToUpperInvariant());

    public static string Key(string text) => Regex.Replace(text.ToLowerInvariant(), @"[^\p{L}\p{N}]", "");
}

public sealed class TruckStore(HttpClient client, IConfiguration configuration)
{
    private string? token;
    private Guid? owner;
    public bool Configured => Uri.TryCreate(configuration["Supabase:Url"], UriKind.Absolute, out var url)
        && url.Scheme == "https" && !string.IsNullOrWhiteSpace(configuration["Supabase:PublishableKey"]);
    public bool SignedIn => token is not null;
    private static readonly System.Text.Json.JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = System.Text.Json.JsonNamingPolicy.SnakeCaseLower
    };

    public async Task SignIn(string username, string password)
    {
        using var response = await Send(HttpMethod.Post, "auth/v1/token?grant_type=password",
            new { email = username.Trim().ToLowerInvariant() + "@users.trucktracker.invalid", password });
        var session = await response.Content.ReadFromJsonAsync<Session>(Json)
            ?? throw new InvalidOperationException("Sign-in returned an empty session.");
        token = session.AccessToken;
        owner = session.User.Id;
    }

    public void SignOut()
    {
        token = null;
        owner = null;
    }

    public async Task<List<Truck>> Read()
    {
        const int pageSize = 500;
        var trucks = new List<Truck>();
        for (var offset = 0; ; offset += pageSize)
        {
            using var response = await Send(HttpMethod.Get,
                $"rest/v1/trucktracker_trucks?select=id,truck_number,partner_name,partner_number,driver_name,driver_number,vehicle_type&order=truck_number,id&limit={pageSize}&offset={offset}");
            var page = await response.Content.ReadFromJsonAsync<List<Truck>>(Json) ?? [];
            trucks.AddRange(page);
            if (page.Count < pageSize) return trucks;
        }
    }

    public async Task<List<Truck>> Save(IEnumerable<Truck> trucks)
    {
        var rows = trucks.Select(row => new { owner_id = owner, row.TruckNumber, row.PartnerName,
            row.PartnerNumber, row.DriverName, row.DriverNumber, row.VehicleType }).ToArray();
        using var response = await Send(HttpMethod.Post, "rest/v1/trucktracker_trucks", rows, returnRows: true);
        return await response.Content.ReadFromJsonAsync<List<Truck>>(Json)
            ?? throw new InvalidOperationException("Reload the register to see the saved trucks.");
    }

    public async Task<Truck> Update(Guid id, Truck row)
    {
        using var response = await Send(HttpMethod.Patch, $"rest/v1/trucktracker_trucks?id=eq.{id}",
            new { row.TruckNumber, row.PartnerName, row.PartnerNumber, row.DriverNumber, row.VehicleType }, returnRows: true);
        var updated = await response.Content.ReadFromJsonAsync<List<Truck>>(Json);
        return updated?.SingleOrDefault()
            ?? throw new InvalidOperationException("This truck could not be updated. Reload the register and try again.");
    }

    private async Task<HttpResponseMessage> Send(HttpMethod method, string path, object? body = null, bool returnRows = false)
    {
        using var request = new HttpRequestMessage(method, $"{configuration["Supabase:Url"]?.TrimEnd('/')}/{path}");
        request.Headers.Add("apikey", configuration["Supabase:PublishableKey"]);
        if (token is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (returnRows) request.Headers.Add("Prefer", "return=representation");
        if (body is not null) request.Content = JsonContent.Create(body, options: Json);
        var response = await client.SendAsync(request);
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
                "A truck value failed a database rule. Check that the visible fields are distinct and at most 160 characters.",
            400 when !string.IsNullOrWhiteSpace(failure?.Code) =>
                $"Supabase rejected the request (HTTP {status}, code {failure.Code}).",
            401 => "Your session expired. Sign out and sign in again.",
            403 => "Your account does not have access.",
            409 => "A truck with that number already exists. Reload the register before retrying.",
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
    private sealed record Session(string AccessToken, Account User);
    private sealed record Account(Guid Id);
}
