BEGIN;

-- Run once at the cutover. Inserts wait until the existing rows are relabeled.
LOCK TABLE public.trucktracker_trucks, public.trucktracker_customers IN SHARE ROW EXCLUSIVE MODE;

UPDATE public.trucktracker_trucks
SET created_by = 'Admin'
WHERE created_by IS DISTINCT FROM 'Admin';

UPDATE public.trucktracker_customers
SET created_by = 'Admin'
WHERE created_by IS DISTINCT FROM 'Admin';

COMMIT;
