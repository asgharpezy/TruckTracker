namespace TruckTracker;

public partial class App
{
    private List<Trip> trips = [];
    private bool addingTrip;
    private Guid? editingTripId;
    private string[] tripDraft = EmptyTripFields();
    private readonly string[] tripFilters = EmptyTripFields();
    private string tripCreatorFilter = "";
    private int tripPage = 1;
    private void FirstTripPage() => tripPage = 1;
    private static string[] EmptyTripFields() => Enumerable.Repeat("", Trip.Labels.Count).ToArray();

    private IEnumerable<Trip> FilteredTrips => trips.Where(trip =>
        trip.Values.Select((value, index) => Matches(value, tripFilters[index])).All(matches => matches)
        && Matches(trip.CreatedBy, tripCreatorFilter));

    private Task OpenTrips()
    {
        Navigate(Screen.Trips);
        return Run(async () => trips = await Store.ReadTrips());
    }

    private void EditTrip(Trip trip)
    {
        editingTripId = trip.Id;
        tripDraft = trip.Values;
        message = "";
    }

    private void CloseTripDraft()
    {
        addingTrip = false;
        editingTripId = null;
        tripDraft = EmptyTripFields();
        message = "";
    }

    private void ClearTripFilters()
    {
        FirstTripPage();
        Array.Fill(tripFilters, "");
        tripCreatorFilter = "";
    }

    private Task SaveTrip() => Run(async () =>
    {
        var trip = Trip.From(tripDraft);
        var editing = editingTripId.HasValue;
        if (editingTripId is Guid id)
        {
            var index = trips.FindIndex(row => row.Id == id);
            if (index < 0) throw new InvalidOperationException("This trip is no longer in the register.");
            trips[index] = await Store.SaveTrip(trip, id);
        }
        else
        {
            trips.Add(await Store.SaveTrip(trip));
        }
        trips = trips.OrderByDescending(row => row.TripDate).ThenBy(row => row.TripId).ToList();
        ClearTripFilters();
        tripPage = trips.FindIndex(row => row.TripId == trip.TripId) / PageSize + 1;
        CloseTripDraft();
        message = editing ? "Trip updated." : "Trip added.";
    });
}
