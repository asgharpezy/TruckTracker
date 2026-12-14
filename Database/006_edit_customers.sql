BEGIN;

GRANT UPDATE (transport_name, customer_name, customer_number)
    ON public.trucktracker_customers TO authenticated;

CREATE POLICY trucktracker_customer_creator_update ON public.trucktracker_customers FOR UPDATE TO authenticated
    USING ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()))
    WITH CHECK ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()));

COMMIT;
