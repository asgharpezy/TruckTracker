BEGIN;

-- A partner may also drive the truck. Keep every other distinctness check.
ALTER TABLE public.trucktracker_trucks
    DROP CONSTRAINT trucktracker_distinct_visible_fields,
    ADD CONSTRAINT trucktracker_distinct_visible_fields CHECK (
        public.trucktracker_distinct_fields(truck_number, partner_name, partner_number, vehicle_type)
        AND public.trucktracker_distinct_fields(truck_number, partner_name, driver_number, vehicle_type)
    );

COMMIT;
