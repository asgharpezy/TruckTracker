BEGIN;

CREATE TABLE public.trucktracker_trips (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_by text NOT NULL,
    created_at timestamptz NOT NULL,
    updated_at timestamptz NOT NULL,
    trip_id varchar(160) UNIQUE NOT NULL CHECK (btrim(trip_id) <> ''),
    trip_date date NOT NULL,
    customer varchar(160) NOT NULL CHECK (btrim(customer) <> ''),
    vehicle_number varchar(160) NOT NULL CHECK (btrim(vehicle_number) <> ''),
    partner_name varchar(160) NOT NULL CHECK (btrim(partner_name) <> ''),
    source varchar(160) NOT NULL CHECK (btrim(source) <> ''),
    destination varchar(160) NOT NULL CHECK (btrim(destination) <> ''),
    advance numeric(14,2) NOT NULL,
    balance numeric(14,2) NOT NULL,
    trip_rate numeric(14,2) NOT NULL
);

CREATE TRIGGER trucktracker_trip_creator BEFORE INSERT ON public.trucktracker_trips
    FOR EACH ROW EXECUTE FUNCTION public.trucktracker_stamp_creator();
CREATE TRIGGER trucktracker_trip_dates BEFORE INSERT OR UPDATE ON public.trucktracker_trips
    FOR EACH ROW EXECUTE FUNCTION public.trucktracker_stamp_dates();

ALTER TABLE public.trucktracker_trips ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trucktracker_trips FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.trucktracker_trips TO authenticated;
GRANT INSERT (trip_id, trip_date, customer, vehicle_number, partner_name, source, destination, advance, balance, trip_rate),
      UPDATE (trip_id, trip_date, customer, vehicle_number, partner_name, source, destination, advance, balance, trip_rate)
    ON public.trucktracker_trips TO authenticated;
CREATE POLICY trucktracker_team_read ON public.trucktracker_trips FOR SELECT TO authenticated
    USING ((SELECT public.trucktracker_is_member()));
CREATE POLICY trucktracker_team_insert ON public.trucktracker_trips FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()));
CREATE POLICY trucktracker_team_update ON public.trucktracker_trips FOR UPDATE TO authenticated
    USING ((SELECT public.trucktracker_is_member()))
    WITH CHECK ((SELECT public.trucktracker_is_member()));

COMMIT;
