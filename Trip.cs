using System.Globalization;

namespace TruckTracker;

public sealed record Trip(string TripId, DateOnly TripDate, string Customer, string VehicleNumber,
    string PartnerName, string Source, string Destination, decimal Advance, decimal Balance, decimal TripRate)
{
    public Guid Id { get; init; }
    public string CreatedBy { get; init; } = "";
    public static readonly IReadOnlyList<string> Labels = ["Trip ID", "Trip date", "Customer",
        "Vehicle number", "Partner name", "Source", "Destination", "Advance", "Balance", "Trip rate"];

    private static string Amount(decimal value) => value.ToString("0.00", CultureInfo.InvariantCulture);
    public string[] Values => [TripId, TripDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        Customer, VehicleNumber, PartnerName, Source, Destination, Amount(Advance), Amount(Balance), Amount(TripRate)];

    public static Trip From(string[] fields)
    {
        var values = fields.Select(field => field.Trim()).ToArray();
        if (values.Any(string.IsNullOrEmpty))
            throw new InvalidOperationException("Fill in all trip fields.");
        if (!DateOnly.TryParseExact(values[1], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var date))
            throw new InvalidOperationException("Enter a valid trip date.");

        decimal Money(int index)
        {
            if (!decimal.TryParse(values[index], NumberStyles.AllowLeadingSign | NumberStyles.AllowDecimalPoint,
                CultureInfo.InvariantCulture, out var amount) || decimal.Round(amount, 2) != amount
                || Math.Abs(amount) >= 1000000000000m)
                throw new InvalidOperationException($"Enter {Labels[index]} with up to 12 digits before the decimal and two after.");
            return amount;
        }
        return new(values[0], date, values[2], values[3], values[4], values[5], values[6], Money(7), Money(8), Money(9));
    }
}
