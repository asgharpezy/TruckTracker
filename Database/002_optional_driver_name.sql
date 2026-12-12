BEGIN;

ALTER TABLE public.trucktracker_trucks
    DROP CONSTRAINT trucktracker_trucks_check,
    ADD CONSTRAINT trucktracker_distinct_visible_fields CHECK (
        public.trucktracker_distinct_fields(
            truck_number, partner_name, partner_number, driver_number, vehicle_type
        )
    );

COMMIT;
