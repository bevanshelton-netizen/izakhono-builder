# IZA RIDE PostgreSQL runtime setup

1. Apply migrations 0001–0006 as the IZAKHONO database migration owner.
2. Run create-app-role.sql as the PostgreSQL administrator.
3. Configure the iza_ride_app password or certificate authentication through the IZAKHONO secret store. Do not commit a connection string or password.
4. Inject the private PostgreSQL connection string and TLS settings into the HOST/NODE runtime.
5. Inject the IZAKHONO PostgreSQL Pool implementation into createIzaRideRuntime together with the FORTRESS, NAV, identity, routing, I-Pay, safety, notification and configuration adapters.
6. Start only through startIzaRideRuntime. Startup refuses a superuser/BYPASSRLS role or an incomplete migration chain.

The application role intentionally cannot change NAV provider identity, tenant records, vehicle records, account identity evidence, ledger entries, trip events, location history or audit history. It has no DELETE or TRUNCATE privilege. RLS is still enforced for all tenant-owned tables.
