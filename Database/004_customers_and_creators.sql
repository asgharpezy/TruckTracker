BEGIN;

-- The existing owner_id is the authenticated creator's immutable account ID.
CREATE FUNCTION public.trucktracker_is_member() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM auth.users AS account
        WHERE account.id = (SELECT auth.uid())
          AND account.email_confirmed_at IS NOT NULL
          AND lower(account.email) IN (
              'admin@users.trucktracker.invalid',
              'naz@users.trucktracker.invalid',
              'zaf@users.trucktracker.invalid'
          )
    );
$$;

CREATE FUNCTION public.trucktracker_creator_name(account_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
    SELECT initcap(split_part(account.email, '@', 1))
    FROM auth.users AS account
    WHERE account.id = account_id;
$$;

CREATE FUNCTION public.trucktracker_stamp_creator() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
    NEW.owner_id := auth.uid();
    NEW.created_by := public.trucktracker_creator_name(NEW.owner_id);
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trucktracker_is_member() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.trucktracker_is_member() TO authenticated;
REVOKE ALL ON FUNCTION public.trucktracker_creator_name(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trucktracker_stamp_creator() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.trucktracker_trucks ADD COLUMN created_by text;
UPDATE public.trucktracker_trucks
SET created_by = coalesce(public.trucktracker_creator_name(owner_id), 'Unknown');
ALTER TABLE public.trucktracker_trucks ALTER COLUMN created_by SET NOT NULL;
CREATE TRIGGER trucktracker_stamp_truck_creator BEFORE INSERT ON public.trucktracker_trucks
    FOR EACH ROW EXECUTE FUNCTION public.trucktracker_stamp_creator();

-- Existing duplicates across accounts must be resolved before moving to a shared register.
CREATE UNIQUE INDEX trucktracker_shared_unique_number
    ON public.trucktracker_trucks (public.trucktracker_value_key(truck_number));
DROP INDEX public.trucktracker_unique_number;

DROP POLICY trucktracker_owner_read ON public.trucktracker_trucks;
DROP POLICY trucktracker_owner_insert ON public.trucktracker_trucks;
DROP POLICY trucktracker_owner_update ON public.trucktracker_trucks;
REVOKE INSERT ON public.trucktracker_trucks FROM authenticated;
GRANT INSERT (truck_number, partner_name, partner_number, driver_name, driver_number, vehicle_type)
    ON public.trucktracker_trucks TO authenticated;

CREATE POLICY trucktracker_team_read ON public.trucktracker_trucks FOR SELECT TO authenticated
    USING ((SELECT public.trucktracker_is_member()));
CREATE POLICY trucktracker_team_insert ON public.trucktracker_trucks FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()));
CREATE POLICY trucktracker_creator_update ON public.trucktracker_trucks FOR UPDATE TO authenticated
    USING ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()))
    WITH CHECK ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()));

CREATE TABLE public.trucktracker_customers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    created_by text NOT NULL,
    transport_name text NOT NULL CHECK (length(transport_name) <= 160),
    customer_name text NOT NULL CHECK (length(customer_name) <= 160),
    customer_number text NOT NULL CHECK (length(customer_number) <= 160),
    CHECK (public.trucktracker_distinct_fields(transport_name, customer_name, customer_number))
);

CREATE TRIGGER trucktracker_stamp_customer_creator BEFORE INSERT ON public.trucktracker_customers
    FOR EACH ROW EXECUTE FUNCTION public.trucktracker_stamp_creator();
ALTER TABLE public.trucktracker_customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trucktracker_customers FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.trucktracker_customers TO authenticated;
GRANT INSERT (transport_name, customer_name, customer_number)
    ON public.trucktracker_customers TO authenticated;
CREATE POLICY trucktracker_team_read ON public.trucktracker_customers FOR SELECT TO authenticated
    USING ((SELECT public.trucktracker_is_member()));
CREATE POLICY trucktracker_team_insert ON public.trucktracker_customers FOR INSERT TO authenticated
    WITH CHECK ((SELECT public.trucktracker_is_member()) AND owner_id = (SELECT auth.uid()));

COMMIT;
