using Microsoft.AspNetCore.Components.WebAssembly.Hosting;
using TruckTracker;

var builder = WebAssemblyHostBuilder.CreateDefault(args);
builder.RootComponents.Add<App>("#app");
builder.Services.AddScoped(_ => new HttpClient());
builder.Services.AddScoped<TruckStore>();
await builder.Build().RunAsync();
