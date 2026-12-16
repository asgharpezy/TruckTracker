BEGIN;

-- Keep existing column grants. Team members can edit register fields, while
-- owner_id, created_by and timestamps remain controlled by the database.
DROP POLICY IF EXISTS trucktracker_creator_update ON public.trucktracker_trucks;
DROP POLICY IF EXISTS trucktracker_team_update ON public.trucktracker_trucks;
CREATE POLICY trucktracker_team_update ON public.trucktracker_trucks
    FOR UPDATE TO authenticated
    USING ((SELECT public.trucktracker_is_member()))
    WITH CHECK ((SELECT public.trucktracker_is_member()));

DROP POLICY IF EXISTS trucktracker_customer_creator_update ON public.trucktracker_customers;
DROP POLICY IF EXISTS trucktracker_customer_team_update ON public.trucktracker_customers;
CREATE POLICY trucktracker_customer_team_update ON public.trucktracker_customers
    FOR UPDATE TO authenticated
    USING ((SELECT public.trucktracker_is_member()))
    WITH CHECK ((SELECT public.trucktracker_is_member()));

COMMIT;
