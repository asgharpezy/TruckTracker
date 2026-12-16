BEGIN;

-- Leave unknown historical dates null. Only new writes receive timestamps.
ALTER TABLE public.trucktracker_trucks
    ADD COLUMN IF NOT EXISTS created_at timestamptz,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz;
ALTER TABLE public.trucktracker_customers
    ADD COLUMN IF NOT EXISTS created_at timestamptz,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz;

CREATE OR REPLACE FUNCTION public.trucktracker_stamp_dates() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.created_at := statement_timestamp();
    ELSE
        NEW.created_at := OLD.created_at;
    END IF;
    NEW.updated_at := statement_timestamp();
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.trucktracker_stamp_dates() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE TRIGGER trucktracker_truck_dates
    BEFORE INSERT OR UPDATE ON public.trucktracker_trucks
    FOR EACH ROW EXECUTE FUNCTION public.trucktracker_stamp_dates();
CREATE OR REPLACE TRIGGER trucktracker_customer_dates
    BEFORE INSERT OR UPDATE ON public.trucktracker_customers
    FOR EACH ROW EXECUTE FUNCTION public.trucktracker_stamp_dates();

COMMIT;
