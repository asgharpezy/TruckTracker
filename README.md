# TruckTracker

An installable Blazor WebAssembly PWA for registering trucks, filtering their details, and importing and exporting Excel workbooks. TruckTracker uses a dedicated Supabase project for its database and accounts. Each account sees its own register.

## Local setup

1. Create a Supabase project named **TruckTracker**. Run the SQL migrations in `Database/` once each in numeric order in the project's SQL Editor. For an existing database, apply only the migrations that have yet to run.
2. In the TruckTracker project's Authentication settings, enable the Email provider and disable public sign-ups. Under **Authentication → Users**, create a user with email `admin@users.trucktracker.invalid`, set the account password, and auto-confirm the user. The app maps the username `Admin` to this internal email. Use a unique password for this account.
3. Copy `wwwroot/appsettings.json` to `wwwroot/appsettings.Development.json`. Set `Supabase.Url` and `Supabase.PublishableKey` to the TruckTracker project URL and its browser publishable key. Keep administrator credentials outside the app.
4. With the .NET 10 SDK and the VS Code C# extension installed, open the TruckTracker folder and press **F5** with **Run TruckTracker** selected. On Linux, the launch profile opens the local app in the Google Chrome Flatpak (`com.google.Chrome`). From a terminal, run `dotnet run --project TruckTracker.csproj` and open the printed URL. Sign in with your TruckTracker username and password.

The online register requires Supabase connectivity. The published service worker caches app assets for installation. It does not cache contact records.

## Import and export

The first worksheet must have the five visible register headings on its first row. Older files may include a Driver Name column. Exporting provides a compatible template and includes the currently filtered rows. Phone numbers export as text. Images work best with clear English column headings or lines such as `Truck number: MH 12 AB 4821`. Files are processed in the browser. Review and correct each extracted row before confirming.

A truck number is unique within its register after ignoring case and separator characters. Within each row, the five visible values are required and must differ. Different trucks can share partner details or vehicle types.

## GitHub Pages

Push the source to the `TruckTracker` repository. In Pages settings select GitHub Actions and set repository variables `TRUCKTRACKER_SUPABASE_URL` and `TRUCKTRACKER_SUPABASE_PUBLISHABLE_KEY`. Apply the migration in the matching Supabase project before dispatching **Build and deploy TruckTracker** on `main`.
