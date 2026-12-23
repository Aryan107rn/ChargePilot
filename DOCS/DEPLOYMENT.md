# Vercel production

The production site is https://chargepilot-india.vercel.app/.
The frontend and API are services of the existing Vercel project configured in the root vercel.json.
GitHub pushes to the connected production branch trigger a deployment of both services.

The frontend calls /api/v1 on its own origin. Keep VITE_API_BASE_URL unset for this deployment.
The /api/stations routes also use the same origin.

The API needs the existing DATABASE_URL for the Supabase PostgreSQL pooler and JWT_ACCESS_SECRET.
Use COOKIE_SECURE=true and include the production origin in CORS_ORIGIN.
Redis is optional. The health endpoint identifies its fallback mode when Redis is unavailable.

Migration 0004 adds chargepilot_documents for catalog garage entries and journey history.
The API applies this additive table definition on first use, under a PostgreSQL advisory lock.
The table enables row-level security and uses the server database connection.
API queries always filter by the authenticated user or the guest browser identifier.
Guest history belongs to that browser. Signed-in history belongs to the account.
Local test runs use isolated memory storage. Production never falls back to a local file for these records.

Run npm run typecheck, npm test, and npm run build before releasing.
After deployment, verify the production health endpoint, vehicle catalog, vehicle selection,
route comparison, charging preferences, range calculator, completed-trip history and garage.
Test the catalog's model list, specifications scroll area and fixed selection action at desktop and mobile widths.

Route time, energy and charging cost remain estimates. Station feeds report unknown availability
unless a provider supplies live connector status. GPS tracking requires the driver's permission.
