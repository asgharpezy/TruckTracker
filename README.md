# TruckTracker

An installable Blazor WebAssembly PWA for registering trucks, filtering their details, and importing and exporting Excel workbooks. TruckTracker uses a dedicated Supabase project for its database and accounts. Admin, Naz and Zaf share the truck and customer registers. All three members can edit every truck and customer. The truck table shows 20 records per page. Filtering and Excel export cover all matching rows. Supabase records the creator on every insert.

## Local setup

1. Create a Supabase project named **TruckTracker**. Run the SQL migrations in `Database/` once each in numeric order in the project's SQL Editor. For an existing database, apply only the migrations that have yet to run.
2. In the TruckTracker project's Authentication settings, enable the Email provider and disable public sign-ups. Under **Authentication → Users**, create a user with email `admin@users.trucktracker.invalid`, set the account password, and auto-confirm the user. The app maps the username `Admin` to this internal email. Use a unique password for this account.
3. In the same Authentication screen, create and auto-confirm `naz@users.trucktracker.invalid` and `zaf@users.trucktracker.invalid` with their assigned passwords. Keep passwords in the account setup only. The users sign in as `Naz` and `Zaf`.
4. Copy `wwwroot/appsettings.json` to `wwwroot/appsettings.Development.json`. Set `Supabase.Url` and `Supabase.PublishableKey` to the TruckTracker project URL and its browser publishable key. Keep administrator credentials outside the app.
5. With the .NET 10 SDK and the VS Code C# extension installed, open the TruckTracker folder and press **F5** with **Run TruckTracker** selected. On Linux, the launch profile opens the local app in the Google Chrome Flatpak (`com.google.Chrome`). From a terminal, run `dotnet run --project TruckTracker.csproj` and open the printed URL. Sign in with your TruckTracker username and password.

The online register requires Supabase connectivity. The published service worker caches app assets for installation. It does not cache contact records.

## Import and export

The first worksheet must have Truck Number, Partner Name, Partner Number, Driver Number and Vehicle Type on its first row. Driver Name is optional. Exporting provides a compatible template and includes the currently filtered rows. Phone numbers export as text. Images work best with clear English column headings or lines such as `Truck number: MH 12 AB 4821`. Files are processed in the browser. Review and correct each extracted row before confirming.

For photos of a screen, hold the phone level and keep all four corners of the table in view. The importer can separate a ruled table from surrounding browser controls and correct a slight tilt. If you see no rows, choose the original image or Excel file instead. Check the preview for recognition errors before saving.

The same truck can have multiple drivers. Red rows match a saved or earlier imported record on truck number, partner name and number, driver name and number, and vehicle type. Comparison ignores case and separators. Two blank driver names match each other. Different vehicle types create separate records. Abbreviations such as 20F and 20 FEET are equivalent. Review green rows before selecting OK. The app checks the register again and sends new records in one request.

## GitHub Pages

Push the source to the `TruckTracker` repository. In Pages settings select GitHub Actions and set repository variables `TRUCKTRACKER_SUPABASE_URL` and `TRUCKTRACKER_SUPABASE_PUBLISHABLE_KEY`. Apply the migration in the matching Supabase project before dispatching **Build and deploy TruckTracker** on `main`.

## Existing database upgrade

Apply `Database/004_customers_and_creators.sql` before deploying the updated app. It backfills each truck’s creator from its existing owner account. It also makes truck numbers unique across the shared register. If two accounts already saved the same truck number, reconcile the duplicate records before applying the migration.

The Customers tab records transport name, customer name, and customer number. It filters on each field and on creator. Truck and customer creator names are set by the database from the signed-in account.

Run `Database/005_backfill_admin_creator.sql` once to label all rows present at the cutover as Admin in **Created By User**. This updates the displayed attribution and preserves the original account IDs and editing permissions. Inserts after the migration use the signed-in account. Applying the script again later would relabel those newer rows as Admin.

Apply `Database/007_shared_phone.sql` after the earlier migrations to allow a shared partner and driver phone number. This changes only the truck validation constraint.

Apply `Database/008_truck_drivers.sql` before deploying the multiple-driver update. It replaces the truck-number index with a unique index on the five identifying fields and permits driver name edits under the existing creator-only update policy.

Run the entire `Database/009_vehicle_type_duplicates.sql` after 007 or 008 to include vehicle type in duplicate detection. It includes the driver name permission from 008. If you went directly from 007 to 009, skip 008 permanently.

Apply `Database/010_record_timestamps.sql` to store timestamps in Supabase only. Inserts and imports set both timestamps. Edits change only `updated_at`. Historical timestamps remain null when unknown.

Apply `Database/011_team_editing.sql` to enable team-wide editing for both registers. The original creator stays unchanged.
Apply `Database/012_trips.sql` after 011 to enable the Trip tab. Team members can add and edit trips. Enter a unique trip ID and enter advance, balance and trip rate separately.

## Browser sessions

TruckTracker stores the Supabase access token, rotating refresh token, expiry and user ID in local storage scoped to the configured project. The app never stores the login form credentials. Use Sign out on shared devices. Browsers can clear site data, and private windows or a separately installed app may use a different storage profile.

At startup the app restores the session, checks membership and loads register data. If connectivity fails, use Retry. The URL fragment keeps the Trucks, Customers or Import page selected on reload. Unsaved forms, local files and OCR previews are not stored. No database migration is needed for session restoration.

Run `node Tests/session.cjs` against the local development server with playwright-core installed. Set `TEST_ORIGIN` for a custom port and `PROFILE` to desktop, firefox, android, iphone or pwa. The tests use simulated Supabase responses and temporary browser profiles. The mobile profiles exercise Chromium and WebKit emulation.
