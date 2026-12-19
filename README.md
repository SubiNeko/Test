# Room Scanner: Object Detection Website

Node.js website that runs three trained YOLO detectors (**Smart TV**, **Refrigerator**, **Router**) in the browser with ONNX Runtime Web,
stores users, detection records, statistics and feedback in a **Supabase (PostgreSQL)** database, and deploys to **Vercel** from **GitHub**.

## Run locally
```
node server.js        # Node 20+, no npm install needed (zero dependencies)
```
Open http://localhost:3000 and register. **The first account registered becomes the administrator.**
Without Supabase variables the site stores data in `data/local-db.json` (development only; not persistent on Vercel).

## 1. Database (Supabase)
1. Create a free project at supabase.com.
2. SQL Editor > New query > paste `supabase/schema.sql` > Run. This creates the `users`, `detections` and `feedback` tables.
3. Project Settings > API: copy the **Project URL** and the **service_role** key.

Relationships: `detections.user_id -> users.id`, `feedback.detection_id -> detections.id`, `feedback.user_id -> users.id` (all cascade on delete).
Access rules: Row Level Security is enabled with no public policies, so the public anon key can read nothing. Only the server function can access data, using the service key.
**Never commit the service key.**

## 2. GitHub
Create a repository, then upload everything in this folder (keep `api`, `lib`, `public`, `supabase`, `package.json`, `vercel.json`, `server.js`).
The `.env` file and `data/` are ignored by `.gitignore`. Each `.onnx` file is about 10 MB, which is under GitHub's 25 MiB browser-upload limit.

## 3. Vercel
Add New > Project > import the repository. Framework Preset **Other**, Root Directory `./`, no build command, Output Directory `public` (already set in `vercel.json`).
Under **Environment Variables** add:

| Name | Value |
|---|---|
| `SUPABASE_URL` | your Project URL |
| `SUPABASE_SERVICE_KEY` | your service_role key |
| `JWT_SECRET` | any long random string |

Deploy, open the production URL, register the admin account, and check `https://YOUR-SITE/api/health` shows `"storage":"supabase"`.

## 4. Before you submit
- Put your **real** training results in `public/model-metrics.json` (precision, recall, F1, mAP, epochs, image counts). Empty values show as "not entered".
- If your class names differ, edit `lib/models.js`.
- Take screenshots from the deployed site for your documentation.

## The 25 required functionalities
| # | Functionality | Where |
|---|---|---|
| 1 | Dashboard | `#/dashboard` |
| 2 | User authentication | `#/login`, `/api/auth/*` (scrypt hashes, signed tokens) |
| 3 | User management | `#/users` (admin: change role, disable, delete) |
| 4 | Model selection | Detect page: one model or all 3 |
| 5 | Image upload detection | Detect > Upload images |
| 6 | Real-time camera detection | Detect > Live camera |
| 7 | Multiple image detection | Select up to 12 images at once |
| 8 | Bounding box visualization | Colored boxes with labels and confidence |
| 9 | Adjustable confidence threshold | Slider, 5% to 95% |
| 10 | Object counting | Counts per class on each result |
| 11 | Detection history | `#/history` |
| 12 | Search and filtering | Text, model, source, date range, no-object only |
| 13 | Detection analytics | `#/analytics` |
| 14 | Model performance dashboard | `#/performance` |
| 15 | Inference time monitoring | Per result, live in camera mode, and avg/min/max/p95 per model |
| 16 | Download detection results | Annotated PNG and JSON per result, CSV from history |
| 17 | Report generation | `#/reports` (print/PDF, CSV, JSON) |
| 18 | Incorrect detection feedback | "Report incorrect result", `#/feedback` |
| 19 | No-object-detected notification | Warning toast and banner |
| 20 | Database integration | Supabase tables via `lib/db.js` |
| 21 | Responsive design | Tested at desktop and 390 px phone width |
| 22 | Error handling and input validation | Client and server validation, friendly errors |
| 23 | Model information page | `#/models` |
| 24 | GitHub integration | Repository + `.gitignore` |
| 25 | Vercel deployment | `vercel.json`, `api/[...path].js` |

Items 24 and 25 become true once you push to GitHub and deploy; they cannot be done from inside this folder.
