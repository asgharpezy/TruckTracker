BEGIN;

-- A truck can have multiple partners or drivers. Vehicle type describes the
-- truck and does not distinguish two assignments. Missing driver names are ''.
CREATE UNIQUE INDEX trucktracker_unique_assignment
    ON public.trucktracker_trucks (
        public.trucktracker_value_key(truck_number),
        public.trucktracker_value_key(partner_name),
        public.trucktracker_value_key(partner_number),
        public.trucktracker_value_key(driver_name),
        public.trucktracker_value_key(driver_number)
    );
DROP INDEX public.trucktracker_shared_unique_number;

-- The existing creator-only UPDATE policy still applies.
GRANT UPDATE (driver_name) ON public.trucktracker_trucks TO authenticated;

COMMIT;
