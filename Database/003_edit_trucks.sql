BEGIN;

GRANT UPDATE (truck_number, partner_name, partner_number, driver_number, vehicle_type)
    ON public.trucktracker_trucks TO authenticated;

CREATE POLICY trucktracker_owner_update ON public.trucktracker_trucks FOR UPDATE TO authenticated
    USING (owner_id = (SELECT auth.uid()))
    WITH CHECK (owner_id = (SELECT auth.uid()));

COMMIT;
