BEGIN;

CREATE FUNCTION public.trucktracker_value_key(text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$ SELECT regexp_replace(lower($1), '[^[:alnum:]]', '', 'g'); $$;

CREATE FUNCTION public.trucktracker_distinct_fields(VARIADIC fields text[]) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
    SELECT count(*) = count(DISTINCT key) AND bool_and(length(key) > 0)
    FROM unnest(fields) AS entry(value)
    CROSS JOIN LATERAL public.trucktracker_value_key(entry.value) AS normalized(key);
$$;

CREATE TABLE public.trucktracker_trucks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    truck_number text NOT NULL CHECK (length(truck_number) <= 160),
    partner_name text NOT NULL CHECK (length(partner_name) <= 160),
    partner_number text NOT NULL CHECK (length(partner_number) <= 160),
    driver_name text NOT NULL CHECK (length(driver_name) <= 160),
    driver_number text NOT NULL CHECK (length(driver_number) <= 160),
    vehicle_type text NOT NULL CHECK (length(vehicle_type) <= 160),
    CHECK (public.trucktracker_distinct_fields(truck_number, partner_name,
        partner_number, driver_name, driver_number, vehicle_type))
);
CREATE UNIQUE INDEX trucktracker_unique_number
    ON public.trucktracker_trucks (owner_id, public.trucktracker_value_key(truck_number));

ALTER TABLE public.trucktracker_trucks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trucktracker_trucks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.trucktracker_trucks TO authenticated;

CREATE POLICY trucktracker_owner_read ON public.trucktracker_trucks FOR SELECT TO authenticated
    USING (owner_id = (SELECT auth.uid()));
CREATE POLICY trucktracker_owner_insert ON public.trucktracker_trucks FOR INSERT TO authenticated
    WITH CHECK (owner_id = (SELECT auth.uid()));

COMMIT;
 