BEGIN;

-- Match the abbreviated vehicle types accepted by the import form.
CREATE OR REPLACE FUNCTION public.trucktracker_vehicle_key(value text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = ''
AS $$
    SELECT CASE public.trucktracker_value_key(value)
        WHEN '20f' THEN '20feet'
        WHEN '22f' THEN '22feet'
        WHEN '24f' THEN '24feet'
        ELSE public.trucktracker_value_key(value)
    END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS trucktracker_unique_record
    ON public.trucktracker_trucks (
        public.trucktracker_value_key(truck_number),
        public.trucktracker_value_key(partner_name),
        public.trucktracker_value_key(partner_number),
        public.trucktracker_value_key(driver_name),
        public.trucktracker_value_key(driver_number),
        public.trucktracker_vehicle_key(vehicle_type)
    );

-- Upgrade from either 007 or 008 only after the six-field index is in place.
DROP INDEX IF EXISTS public.trucktracker_unique_assignment;
DROP INDEX IF EXISTS public.trucktracker_shared_unique_number;

-- Also cover databases that skipped 008. Creator-only RLS still applies.
GRANT UPDATE (driver_name) ON public.trucktracker_trucks TO authenticated;

COMMIT;
