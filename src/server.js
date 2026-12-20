import {mountOutboundMail} from './outboundMail.js';
import {extraSelect,extras,validateExtras,plans,refresh} from './followUpStore.js';
import {today} from './followUp.js';

import { captureFeedback } from './feedbackSnapshot.js';
import { normalizeIndustryPatch } from "./contactIndustry.js";
import { ageAwaitingContacts } from "./contactWorkflowAging.js";
import { INTERVIEW_STAGES, POSITION_STATUSES, normalizeWorkflowPatch, compatibilityStatusForCreate, legacyWorkflowDefaults } from './contactWorkflow.js';
import { latestQualityGates, createQualityGateLoader } from './qualityGates.js';
import { snapshotConfig, createReadOnlySnapshotPool, createSnapshotSource, fetchSnapshot, createGuestSnapshots, snapshotBusinessRead } from './demoSnapshot.js';
import { loadEnvironment, resolveEnvironment, createDatabaseRuntime } from "./environment.js";
import {mountFeedback} from '../employerFeedback.js';
import {mountNetwork} from "../network.js";
import { requireAdmin } from "./adminAccess.js";
import { createSessionTrendHandler } from "./sessionTrend.js";
import { Octokit } from "@octokit/rest";
import bcrypt from "bcrypt";
import session from "express-session";

import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import fs from "fs/promises";
import mysql from "mysql2/promise";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log("ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒâ€šÃ‚Â¥ NEW BUILD VERSION LOADED");

console.log("ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒâ€šÃ‚Â¥ LOADING SERVER FILE:", __filename);

loadEnvironment(process.env, dotenv.config, path.resolve(__dirname, '..'));
const environment = resolveEnvironment(process.env);
const APP_ENV = environment.appEnv;
const enhanced=(APP_ENV==='qa'||process.env.FOLLOW_UP_ENABLED==='true') && !['demo','test'].includes(APP_ENV);
const DB_NAME = environment.database;
const COMMIT_SHA = environment.buildCommitSha;
const IS_SANDBOX = APP_ENV === "demo";
const entrySnapshotConfig = snapshotConfig(process.env, APP_ENV);
const octokit = new Octokit({ auth: process.env.GITHUB_TOKEN });

const DEMO_MODE = String(process.env.DEMO_MODE).trim().toLowerCase() === "true";

// Railway Git deployments supply RAILWAY_GIT_COMMIT_SHA; other builds must
// inject BUILD_COMMIT_SHA from the checked-out revision.


if (APP_ENV === "qa") {
  if (DB_NAME !== "careerops_qa") {
    throw new Error("QA requires DB_NAME=careerops_qa");
  }

  for (const name of ["DB_HOST", "DB_PORT", "DB_USER", "DB_PASSWORD", "SESSION_SECRET"]) {
    if (!process.env[name]?.trim()) {
      throw new Error(`QA requires ${name}`);
    }
  }

  if (!/^\d+$/.test(process.env.DB_PORT) || Number(process.env.DB_PORT) < 1 || Number(process.env.DB_PORT) > 65535) {
    throw new Error("QA requires a valid DB_PORT");
  }

  if (
    DEMO_MODE ||
    process.env.NODE_ENV?.trim().toLowerCase() === "test"
  ) {
    throw new Error("QA cannot run with DEMO_MODE or NODE_ENV=test");
  }

  if (!/^[0-9a-f]{40}$/i.test(COMMIT_SHA || "")) {
    throw new Error("QA requires a full Git commit SHA in RAILWAY_GIT_COMMIT_SHA or BUILD_COMMIT_SHA");
  }
}

const ACTIVE_THRESHOLD_MINUTES = 1;
const STALE_THRESHOLD_MINUTES = 5;

const app = express();
// Railway's HTTPS edge is the immediate proxy. Never trust an arbitrary chain.
// Production ingress must reach this listener through that edge only.
if (APP_ENV === "production" || APP_ENV === "qa" || (IS_SANDBOX && entrySnapshotConfig)) app.set("trust proxy", 1);

app.use((req, res, next) => {
  console.log(`REQ ${req.method} ${req.path}`);
  next();
});

const PORT = process.env.PORT || 3000;

function isCIMode() {
  return APP_ENV === "test";
}

let inMemoryContacts = [];
let inMemoryContactId = 1;

console.log("Validated runtime", { environment: APP_ENV, database: DB_NAME });
// Read-only identity/grant verification completes before accepting requests.
const { pool, demoPool } = await createDatabaseRuntime(mysql, environment);

async function verifyDemoDatabase() {
  const [rows] = await demoPool.query(
    "SELECT DATABASE() AS db"
  );

  const actualDatabase = rows[0]?.db;
  const expectedDatabase = process.env.DEMO_DB_NAME;

  if (!actualDatabase || actualDatabase !== expectedDatabase) {
    throw new Error(
      `DEMO database safety check failed: expected ${expectedDatabase}, connected to ${actualDatabase}`
    );
  }

  if (
    process.env.DEMO_DB_HOST === process.env.DB_HOST &&
    Number(process.env.DEMO_DB_PORT || 3306) ===
      Number(process.env.DB_PORT || 3306) &&
    process.env.DEMO_DB_NAME === DB_NAME
  ) {
    throw new Error(
      "DEMO database safety check failed: LIVE and DEMO resolve to the same database"
    );
  }

  console.log("DEMO DB VERIFIED:", actualDatabase);
}

app.use(cors());
app.use('/api/mail',express.json({limit:'4mb'}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get(/^\/src\/App\.js/, (req, res) => {
  res.type("application/javascript");
  res.sendFile(path.join(__dirname, "App.js"));
});

app.use('/src', (req,res,next)=>{res.setHeader('Cache-Control','no-store');next();});
app.get(/^\/src\/validateContact\.js/, (req, res) => {
  res.type("application/javascript");
  res.sendFile("validateContact.js", {root:__dirname});
});

app.use(
  "/src",
  express.static(path.join(__dirname), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith(".js")) {
        res.setHeader("Content-Type", "application/javascript");
      }
    }
  })
);;

if(APP_ENV!=="qa") app.use(express.static(path.join(__dirname, "../ui"), {setHeaders:(res,filePath)=>{if(/\.(html|css|js)$/.test(filePath))res.setHeader('Cache-Control','no-store');}}));
app.use((req, res, next) => {
  console.log(`REQ ${req.method} ${req.path}`);
  next();
});

app.use(
  session({
    secret: APP_ENV === "production"
      ? process.env.SESSION_SECRET
      : process.env.SESSION_SECRET || "careerops-secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: ["production","qa"].includes(APP_ENV) ? true : (IS_SANDBOX && entrySnapshotConfig ? "auto" : false),
      sameSite: "lax",
      ...(IS_SANDBOX && entrySnapshotConfig ? { maxAge: 60 * 60 * 1000 } : {}),
      httpOnly: true
    }
  })
);

for(const [name,file] of [['msal-browser.js','lib/msal-browser.min.js'],['msal-redirect-bridge.js','lib/redirect-bridge/msal-redirect-bridge.min.js']]){
 app.get('/mail-vendor/'+name,(_req,res)=>res.type('application/javascript').sendFile(path.resolve(__dirname,'../node_modules/@azure/msal-browser',file)));
}
mountOutboundMail(app,{pool,requireAdmin,production:APP_ENV==='production'&&!DEMO_MODE});
if(APP_ENV==='qa'){
  const {mountQA}=await import('../insights-dev/qa.mjs')
  mountQA(app,pool)
  // Use only the QA schema and a QA-only relay key for the shared administrator interface.
  const {mountInsights}=await import('../customerInsights.js')
  const qaPool={
    query:sql=>pool.query(sql.replaceAll('customer_visits','qa_visits').replaceAll('customer_feedback','qa_feedback')),
    execute:(sql,args)=>pool.execute(sql.replaceAll('customer_visits','qa_visits').replaceAll('customer_feedback','qa_feedback'),args)
  }
  mountInsights(app,qaPool,process.env.SESSION_SECRET)
  app.use(express.static(path.join(__dirname,'../ui'),{index:false}))
}
const integratedDev=APP_ENV==='dev'&&process.env.INSIGHTS_INTEGRATED==='1'
export const devPool=integratedDev?pool:null
if(integratedDev)app.use((req,res,next)=>{
  if(req.previewAdmin!==true)return res.sendStatus(403)
  // The loopback preview gateway validates its HttpOnly session before dispatch.
  req.session.user={id:1,full_name:'DEV administrator',email:'admin@example.invalid',role:'admin'}
  next()
})
const guestSnapshots = IS_SANDBOX && entrySnapshotConfig
  ? createGuestSnapshots({ load: () => fetchSnapshot(entrySnapshotConfig) }) : null;

if (APP_ENV === 'production' && entrySnapshotConfig) {
  const {mountInsights}=await import('../customerInsights.js')
  mountInsights(app,pool,entrySnapshotConfig.token)
  const snapshotPool = await createReadOnlySnapshotPool(mysql, environment.primary, entrySnapshotConfig);
  app.get('/internal/demo-snapshot', createSnapshotSource({ pool: snapshotPool, token: entrySnapshotConfig.token, feedback: () => captureFeedback(pool) }));
}
if (guestSnapshots) {
  const {mountCustomerRelay}=await import('../customerRelay.js');
  mountCustomerRelay(app,entrySnapshotConfig);
  let entryCredits = 10;
  let lastEntryRefill = Date.now();
  app.post('/api/demo-snapshot/session', async (req, res) => {
    if (req.headers.origin && req.headers.origin !== req.protocol + '://' + req.get('host')) {
      return res.status(403).json({ error: 'Same-origin entry required.' });
    }
    const now = Date.now();
    entryCredits = Math.min(10, entryCredits + (now - lastEntryRefill) / 1000);
    lastEntryRefill = now;
    if (entryCredits < 1) return res.status(429).json({ error: 'Please wait before starting another view.' });
    entryCredits--;
    const oldId = req.sessionID;
    try {
      await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve()));
      guestSnapshots.drop(oldId);
      const snapshot = await guestSnapshots.enter(req.sessionID);
      req.session.user = { id: 0, email: 'guest@careerops.com', full_name: 'Guest', role: 'guest' };
      req.session.demoSnapshotExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ user: req.session.user, app_env: APP_ENV, snapshot: { capturedAt: snapshot.capturedAt } });
    } catch {
      return res.status(503).json({ error: 'A fresh LIVE view is unavailable. Please try again.' });
    }
  });
  app.use((req, res, next) => {
    const apiPath = req.path.toLowerCase().replace(/\/$/, '');
    if (!/^\/api(?:\/|$)/i.test(req.path) || apiPath === '/api/auth/logout') return next();
    res.setHeader('Cache-Control', 'no-store');
    const snapshot = guestSnapshots.get(req.sessionID);
    if (!snapshot) return res.status(401).json({ error: 'Your DEMO snapshot has ended. Continue as Guest to start a new view.' });
    if (!['GET', 'HEAD'].includes(req.method) &&
        !['/api/analytics/start', '/api/analytics/heartbeat'].includes(apiPath)) {
      return res.status(403).json({ error: 'Business changes are disabled in DEMO.' });
    }
    req.demoSnapshot = snapshot;
    return snapshotBusinessRead(req, res, next);
  });
}

function rejectDemoWrite(res, action = "This action") {
  // CI test runs use isolated in-memory data and must be allowed to seed fixtures.
  if (isCIMode()) {
    return false;
  }

  if (!IS_SANDBOX && !DEMO_MODE) {
    return false;
  }

  res.status(403).json({
    success: false,
    error: `${action} is disabled in the CareerOps Demo.`
  });

  return true;
}
if((APP_ENV==='production'||APP_ENV==='qa'||integratedDev)&&!DEMO_MODE) mountFeedback(app,pool,requireAdmin);
mountNetwork(app,{pool,production:(APP_ENV==="production" || APP_ENV==="qa" || integratedDev) && !DEMO_MODE,demo:IS_SANDBOX,config:entrySnapshotConfig,requireAuth});

function requireAuth(req, res, next) {


  if (IS_SANDBOX) {
    if (!req.session.user) {
      req.session.user = {
        id: 0,
        email: "guest@careerops.com",
        full_name: "Sandbox User",
        role: "guest"
      };
    }
    return next();
  }

  if (!req.session.user) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
}

app.post("/api/auth/register", async (req, res) => {
  if(APP_ENV==="qa")return res.sendStatus(403)
  // LIVE uses its existing owner account; public account creation is disabled.
  if (APP_ENV === "production") {
    return res.status(403).json({ error: "Registration is disabled in production." });
  }
  if (rejectDemoWrite(res, "Registration")) return;

  try {
    const { email, password, full_name } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const trimmedEmail = String(email).trim().toLowerCase();
    const trimmedName = full_name ? String(full_name).trim() : null;

    if (password.length < 8) {
      return res.status(400).json({ error: "Password must be at least 8 characters." });
    }

    const [existingUsers] = await pool.query(
      "SELECT id FROM users WHERE email = ?",
      [trimmedEmail]
    );

    if (existingUsers.length > 0) {
      return res.status(409).json({ error: "User already exists." });
    }

    const password_hash = await bcrypt.hash(password, 12);

    const [result] = await pool.query(
      `
      INSERT INTO users (email, password_hash, full_name)
      VALUES (?, ?, ?)
      `,
      [trimmedEmail, password_hash, trimmedName]
    );

    req.session.user = {
      id: result.insertId,
      email: trimmedEmail,
      full_name: trimmedName
    };

    res.status(201).json({
      message: "User registered successfully.",
      user: req.session.user
    });
  } catch (error) {
    console.error("Register failed:", error);
    res.status(500).json({ error: "Failed to register user." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const trimmedEmail = String(email).trim().toLowerCase();

    if (APP_ENV === "test") {
      req.session.user = {
        id: 0,
        email: trimmedEmail,
        full_name: "Sandbox User",
        role: "admin"
      };

      return res.json({
        message: "Login successful.",
        user: req.session.user
      });
    }

    const [users] = await pool.query(
      `
      SELECT id, email, full_name, password_hash${APP_ENV === "dev" ? ", role" : ""}
      FROM users
      WHERE email = ?
      `,
      [trimmedEmail]
    );

    if (users.length === 0) {
      return res.status(401).json({ error: "Invalid email or password." });
    }

    const user = users[0];

    const passwordMatches = await bcrypt.compare(password, user.password_hash);

    if (!passwordMatches) {
  return res.status(401).json({ error: "Invalid email or password." });
    }

    if (APP_ENV === "dev" && !["admin", "user", "guest"].includes(user.role)) {
      delete req.session.user;
      return res.status(403).json({ error: "Invalid DEV account role." });
    }

    await pool.query(
      `
      UPDATE users
      SET last_login_at = NOW()
      WHERE id = ?
      `,
      [user.id]
    );

    req.session.user = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      role: APP_ENV === "dev" ? user.role
        : user.email === "b.r.lewis@outlook.com" ? "admin" : "guest"
    };

    const acceptsHtml = (req.headers.accept || "").includes("text/html");

    if (acceptsHtml) {
      return res.redirect("/");
    }

    res.json({
      message: "Login successful.",
      user: req.session.user
    });
  } catch (error) {
    console.error("Login error:", error);
    return res.status(500).json({ error: error.message });
  }
});

app.post("/api/auth/logout", requireAuth, async (req, res) => {
  guestSnapshots?.drop(req.sessionID);
  req.session.destroy((err) => {
    if (err) {
      console.error("Logout failed:", err);
      return res.status(500).json({ error: "Failed to log out." });
    }

    res.clearCookie("connect.sid", { secure: APP_ENV === "production" ? true : (IS_SANDBOX && entrySnapshotConfig ? "auto" : false),
      sameSite: "lax",
      ...(IS_SANDBOX && entrySnapshotConfig ? { maxAge: 60 * 60 * 1000 } : {}), httpOnly: true });
    res.json({ message: "Logout successful." });
  });
});

app.get("/version", (_req, res) => {
  res.json({ app: "careerops-platform", environment: APP_ENV, commit: COMMIT_SHA,
    ...(guestSnapshots ? { demoEntrySnapshots: true } : {}) });
});

app.get("/health", (req, res) => {
  res.status(200).send("ok");
});

app.get("/api/analytics/ping", requireAdmin, (req, res) => {
  console.log("REQ GET /api/analytics/ping");
  res.json({
    success: true,
    app: "careerops-platform",
    env: APP_ENV,
    db: DB_NAME,
    time: new Date().toISOString()
  });
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  if (!req.session.user) {
    return res.status(401).json({ error: "Not authenticated." });
  }

  res.json({
    user: req.session.user,
    app_env: APP_ENV,
    follow_up_enabled: enhanced
  });
});

function getWeekStart() {
  const today = new Date();
  const day = today.getDay(); // 0 = Sunday
  const start = new Date(today);
  start.setDate(today.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start;
}

function getWeekEnd() {
  const start = getWeekStart();
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);
  return end;
}
function formatReportFileDate(date = new Date()) {
  const day = String(date.getDate()).padStart(2, "0");
  const monthNames = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
  const month = monthNames[date.getMonth()];
  const year = date.getFullYear();
  return `${day}${month}${year}`;
}

async function ensureReportsDir() {
  const reportsDir = path.join(process.cwd(), "reports");
  await fs.mkdir(reportsDir, { recursive: true });
  return reportsDir;
}

app.get("/setup-db", requireAdmin, (_req, res) => {
  res.status(410).json({ error: "Database setup through HTTP is disabled." });
});


app.get("/", (req, res) => {
  try {
    const indexPath = path.join(__dirname, "../ui/index.html");
    console.log("ROOT HIT", {
      hasUser: !!req.session?.user,
      demoMode: DEMO_MODE,
      indexPath
    });

    if (!req.session?.user && !DEMO_MODE) {
      console.log("ROOT REDIRECT -> /login.html");
      return res.redirect("/login.html");
    }

    console.log("ROOT SENDFILE ->", indexPath);
    return res.sendFile(indexPath);
  } catch (err) {
    console.error("Root route error:", err);
    return res.status(500).send("Server error");
  }
});

app.get("/api/contacts", requireAuth, async (req, res) => {
 
 console.log("HIT PROTECTED /api/contacts ROUTE");
  console.log("GET /api/contacts MODE:", DEMO_MODE);

try {
  if (isCIMode()) {
    console.log("CI GET /api/contacts RETURNING:", inMemoryContacts.length);
    return res.json(inMemoryContacts);
  }

    const [rows] = await pool.query(`
      SELECT
        id,
        date_contacted,
        recruiter_name,
        company,
        role_level,
        role_type,
        role_category,
        hiring_stage,
        position_status,
        DATE_FORMAT(interview_date, '%Y-%m-%d') AS interview_date,
        location,
        comp_range,
        status,
        relationship_status,
        reported_to_unemployment AS reported_unemployment,
        follow_up_date AS next_follow_up_date,
        phone,
        email,
        address,
        website,
        notes,
        industry,
        entered_by ${enhanced?', '+extraSelect:''}
      FROM recruiter_tracker
      ORDER BY id DESC
    `);

    console.log("GET /api/contacts ROW COUNT:", rows.length);
    const visibleRows = IS_SANDBOX
      ? rows.map(({ notes, ...contact }) => contact)
      : rows;

    if(enhanced)res.set("X-Follow-Up","enabled");
    return res.json(enhanced?await plans(pool,visibleRows):visibleRows);
  } catch (error) {
    console.error("GET /api/contacts failed:", error);
    return res.status(500).json({ error: "Failed to fetch contacts" });
  }
});

const getLatestGates=createQualityGateLoader(octokit,{cacheMs:process.env.GITHUB_TOKEN?60000:300000});
app.get("/api/github/actions-summary", async (req, res) => {
  try {
    res.setHeader('Cache-Control','no-store');
    res.json((isCIMode()||integratedDev)
      ? await latestQualityGates({actions:{listWorkflowRuns:async()=>({data:{workflow_runs:[]}})}})
      : await getLatestGates());
  } catch (error) {
    console.error("GitHub Actions Summary Failed:", {
      message: error.message,
      status: error.status,
      response: error.response?.data
    });

    res.status(500).json({
      error: "Failed to load GitHub Actions summary"
    });
  }
});

    app.get("/api/reports", requireAuth, async (req, res) => {
      try {
        const [rows] = await pool.query(`
  SELECT
    wr.id,
    wr.week_start,
    wr.week_end,
    wr.submitted,
    wr.submitted_at
  FROM weekly_reports wr
  INNER JOIN (
    SELECT
      week_start,
      week_end,
      MAX(id) AS max_id
    FROM weekly_reports
    WHERE submitted = 1
    GROUP BY week_start, week_end
  ) latest
    ON wr.id = latest.max_id
  ORDER BY wr.week_start DESC, wr.id DESC
`);

        res.json(rows);
      } catch (error) {
        console.error("GET /api/reports failed:", error);
        res.status(500).json({ error: "Failed to load weekly reports" });
      }
    });

    app.get("/api/reports/unemployment", requireAuth, async (req, res) => {
      try {
        const isAdmin = req.session?.user?.role === "admin";

        if (IS_SANDBOX && !isAdmin) {
          return res.status(403).json({ error: "Read-only mode." });
        }

        const { start, end } = req.query;

        const [rows] = await pool.query(
          `
      SELECT
        id,
        DATE_FORMAT(date_contacted, '%m/%d/%Y') AS date_contacted,
        recruiter_name,
        company,
        role_level,
        role_type,
        role_category,
        hiring_stage,
        position_status,
        location,
        comp_range,
        status,
        relationship_status,
        phone,
        email,
        address,
        website,
        notes,
        reported_to_unemployment
      FROM recruiter_tracker
      WHERE reported_to_unemployment = 'Yes'
        AND DATE(date_contacted) BETWEEN ? AND ?
      ORDER BY date_contacted DESC, id DESC
      `,
          [start, end]
        );

        res.json({
          report_start: start,
          report_end: end,
          total_jobs_reported: rows.length,
          jobs: IS_SANDBOX ? rows.map(({ notes, ...contact }) => contact) : rows
        });
      } catch (error) {
        console.error("Unemployment report failed:", error);
        res.status(500).json({ error: "Error generating unemployment report" });
      }
    });

app.get("/api/reports/unemployment/export", requireAuth, async (req, res) => {
  try {
    const { start, end } = req.query;

    const [rows] = await pool.query(
      `
      SELECT
        rt.date_contacted,
        rt.company,
        rt.recruiter_name,
        rt.status,
        rt.hiring_stage,
        rt.position_status,
        rt.role_category,
        rt.email,
        rt.phone
      FROM recruiter_tracker rt
      WHERE rt.date_contacted BETWEEN ? AND ?
      ORDER BY rt.date_contacted DESC
      `,
      [start, end]
    );

    // Convert to CSV
    const headers = ["Date", "Company", "Recruiter", "Previous Status", "Hiring Workflow", "Position Status", "Role Type", "Email", "Phone"];
    const csvRows = [
      headers.join(","),
      ...rows.map(r =>
        [
          r.date_contacted,
          `"${r.company}"`,
          `"${r.recruiter_name}"`,
          r.status,
          r.hiring_stage || "",
          r.position_status || "",
          r.role_category || "",
          r.email || "",
          r.phone || ""
        ].join(",")
      )
    ];

    const csv = csvRows.join("\n");

    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="unemployment-report-${start}-to-${end}.csv"`
    );

    res.send(csv);
  } catch (error) {
    console.error("Export failed:", error);
    res.status(500).json({ error: "Failed to export report" });
  }
});

    app.get("/api/reports/:id", requireAuth, async (req, res) => {
      try {
        const reportId = req.params.id;

        const [reportRows] = await pool.query(
          `
      SELECT
        id,
        week_start,
        week_end,
        submitted,
        submitted_at
      FROM weekly_reports
      WHERE id = ?
      `,
          [reportId]
        );

        if (!reportRows.length) {
          return res.status(404).json({ error: "Report not found" });
        }

        const report = reportRows[0];

        const [employerRows] = await pool.query(
          `
      SELECT
        rt.id,
        rt.date_contacted,
        rt.recruiter_name,
        rt.company,
        rt.role_level,
        rt.role_type,
        rt.role_category,
        rt.hiring_stage,
        rt.position_status,
        rt.location,
        rt.comp_range,
        rt.status,
        rt.relationship_status,
        rt.phone,
        rt.email,
        rt.address,
        rt.website,
        rt.notes,
        rt.reported_to_unemployment
        FROM report_job_contacts rjc
        JOIN recruiter_tracker rt
          ON rt.id = rjc.recruiter_tracker_id
        WHERE rjc.report_id = ?
      ORDER BY rt.date_contacted DESC, rt.id DESC
      `,
          [reportId]
        );

        const visibleEmployers = IS_SANDBOX
          ? employerRows.map(({ notes, ...employer }) => employer)
          : employerRows;

        res.json({
          ...report,
          employers: visibleEmployers
        });
      } catch (error) {
        console.error("GET /api/reports/:id failed:", error);
        res.status(500).json({ error: "Failed to load weekly report detail" });
      }
    });

      app.get("/api/contacts/export", requireAuth, async (req, res) => {
        try {
          const [rows] = await pool.query(`
        SELECT
          id,
          date_contacted,
          recruiter_name,
          company,
          role_level,
          role_type,
          role_category,
          hiring_stage,
          position_status,
          location,
          comp_range,
          status,
          relationship_status,
          phone,
          email,
          address,
          website,
          notes
        FROM recruiter_tracker
        ORDER BY date_contacted DESC
      `);

          if (rows.length === 0) {
            return res.status(404).send("No data found");
          }

          const headers = [
            "ID",
            "Date Contacted",
            "Recruiter Name",
            "Company",
            "Role",
            "Previous Role Category",
            "Role Type",
            "Hiring Workflow",
            "Position Status",
            "Location",
            "Comp Range",
            "Previous Status",
            "Relationship Status",
            "Phone",
            "Email",
            "Address",
            "Website",
            ...(IS_SANDBOX ? [] : ["Notes"])
          ].join(",");

          const csv = [
            headers,
            ...rows.map(row =>
              Object.values(IS_SANDBOX ? (({ notes, ...publicContact }) => publicContact)(row) : row)
                .map((value, index) => {
                  if (index === 1 && value) {
                    const d = new Date(value);
                    const formatted = `${(d.getMonth() + 1).toString().padStart(2, "0")}/${d
                      .getDate()
                      .toString()
                      .padStart(2, "0")}/${d.getFullYear()}`;
                    return `"${formatted}"`;
                  }

                  return `"${(value ?? "").toString().replace(/"/g, '""')}"`;
                })
                .join(",")
            )
          ].join("\n");

          res.header("Content-Type", "text/csv");
          res.attachment("recruiter_export.csv");
          res.send(csv);
        } catch (error) {
          console.error("CSV export failed:", error);
          res.status(500).send("Error generating CSV");
        }
      });

app.post("/api/contacts", requireAuth, async (req, res) => {
  if (rejectDemoWrite(res)) return;
  const industryPatch = normalizeIndustryPatch(req.body);
  if (!industryPatch.valid) return res.status(400).json({ error: industryPatch.error });
  req.body = { ...req.body, ...industryPatch.values };
  const invalid=validateExtras(req.body);
  if(invalid)return res.status(400).json({error:invalid});
  const workflow=normalizeWorkflowPatch(req.body);
  if(!workflow.valid)return res.status(400).json({error:workflow.errors.join(' ')});
  req.body={...req.body,...legacyWorkflowDefaults(req.body),...workflow.values};


  try {

    // CI shortcut (no database)
    if (isCIMode()) {
      console.log("CI POST /api/contacts BEFORE:", inMemoryContacts.length);

      const newContact = {
        id: inMemoryContactId++,
        ...req.body,
        status: compatibilityStatusForCreate(req.body)
      };

      inMemoryContacts.push(newContact);

      console.log(
        "CI POST /api/contacts AFTER:",
        inMemoryContacts.length
      );

      return res.status(201).json({
        message: "Contact created successfully",
        id: newContact.id
      });
    }

    // Existing production database logic continues here...

    const {
      date_contacted,
      recruiter_name,
      company,
      role_level,
      role_type,
      role_category,
      hiring_stage,
      position_status,
      location,
      comp_range,
      status,
      relationship_status,
      reported_unemployment,
      next_follow_up_date,
      phone,
      email,
      address,
      website,
      industry,
      notes
    } = req.body;


    const [result] = await pool.query(
      `
      INSERT INTO recruiter_tracker (
        date_contacted,
        recruiter_name,
        company,
        role_level,
        role_type,
        role_category,
        hiring_stage,
        position_status,
        location,
        comp_range,
        status,
        relationship_status,
        reported_to_unemployment,
        follow_up_date,
        phone,
        email,
        address,
        website,
        industry,
        notes,
        stage_entered_at,
        interview_date,
        entered_by ${enhanced?', '+Object.keys(extras(req,true)).join(','):''}
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? IS NULL, NULL, UTC_TIMESTAMP()), ?, ? ${enhanced?Object.keys(extras(req,true)).map(()=>", ?").join(""):""})
      `,
      [
        date_contacted || null,
        recruiter_name || null,
        company || null,
        role_level || null,
        role_type || null,
        role_category || null,
        hiring_stage || null,
        position_status || null,
        location || null,
        comp_range || null,
        compatibilityStatusForCreate(req.body),
        relationship_status || null,
        reported_unemployment || "No",
        next_follow_up_date || null,
        phone || null,
        email || null,
        address || null,
        website || null,
        industry || null,
        notes || null,
        hiring_stage || null,
        req.body.interview_date ?? null,
        workflow.values.entered_by ?? null,
        ...(enhanced?Object.values(extras(req,true)):[])
      ]
    );

    res.status(201).json({
      message: "Contact created successfully",
      id: result.insertId
    });
  } catch (error) {
    console.error("POST /api/contacts failed:", {
      message: error.message,
      code: error.code,
      errno: error.errno,
      sqlMessage: error.sqlMessage,
      sqlState: error.sqlState
    });
    res.status(500).json({ error: error.message });
  }
});

    app.get("/api/analytics/sessions-today", requireAuth, async (req, res) => {
      try {
        const [rows] = await pool.query(`
          SELECT COUNT(*) AS sessions_today
          FROM users
          WHERE DATE(last_login_at) = CURDATE()
        `);

        res.json({
          sessions_today: rows[0]?.sessions_today ?? 0
        });
      } catch (error) {
        console.error("GET /api/analytics/sessions-today failed:", error);
        res.json({ sessions_today: 0 });
      }
    });

    app.get("/api/validation-runs", requireAuth, async (req, res) => {
      try {
        const [rows] = await pool.query(
          `
      SELECT
        id,
        run_type,
        status,
        started_at,
        completed_at,
        duration_ms,
        trigger_source,
        notes,
        created_at
      FROM validation_runs
      ORDER BY id DESC
      `
        );

        res.json(rows);
      } catch (error) {
        console.error("GET /api/validation-runs failed:", error);
        res.status(500).json({ error: "Failed to load validation run history." });
      }
    });

app.post("/api/validation-runs/start", requireAdmin, async (req, res) => {
    if (rejectDemoWrite(res)) return;
      try {
        const { run_type, trigger_source, notes } = req.body;

        const [result] = await pool.query(
          `
      INSERT INTO validation_runs (
        run_type,
        status,
        started_at,
        trigger_source,
        notes
      )
      VALUES (?, 'STARTED', NOW(), ?, ?)
      `,
          [run_type, trigger_source || null, notes || null]
        );

        res.status(201).json({
          id: result.insertId,
          message: "Validation run started."
        });
      } catch (error) {
        console.error("POST /api/validation-runs/start failed:", error);
        res.status(500).json({ error: "Failed to start validation run." });
      }
    });

app.put("/api/contacts/:id", requireAuth, async (req, res) => {
  if (rejectDemoWrite(res)) return;
  const industryPatch = normalizeIndustryPatch(req.body);
  if (!industryPatch.valid) return res.status(400).json({ error: industryPatch.error });
  req.body = { ...req.body, ...industryPatch.values };
  const invalid=validateExtras(req.body);
  if(invalid)return res.status(400).json({error:invalid});
  const workflow=normalizeWorkflowPatch(req.body);
  if(!workflow.valid)return res.status(400).json({error:workflow.errors.join(' ')});
  req.body={...req.body,...workflow.values};


  try {

    // ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‹Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â° CI shortcut (no DB)
    if (isCIMode()) { 
      const id = Number(req.params.id);
      const index = inMemoryContacts.findIndex((c) => c.id === id);

      if (index === -1) {
        return res.status(404).json({ error: "Contact not found" });
      }

      let finalReportedUnemployment = req.body.reported_unemployment ?? inMemoryContacts[index].reported_unemployment ?? "No";
      let finalDateReported = req.body.date_reported ?? inMemoryContacts[index].date_reported ?? null;

      if (String(req.body.status || "").trim().toLowerCase() === "submitted") {
        finalReportedUnemployment = "Yes";
        finalDateReported = new Date().toISOString();
      }

      inMemoryContacts[index] = {
        ...inMemoryContacts[index],
        ...req.body,
        id,
        reported_unemployment: finalReportedUnemployment,
        date_reported: finalDateReported
      };

      return res.json({ message: "Contact updated successfully" });
    }

    const { id } = req.params;
    const {
      date_contacted,
      recruiter_name,
      company,
      role_level,
      role_type,
      role_category,
      hiring_stage,
      position_status,
      location,
      comp_range,
      status,
      relationship_status,
      reported_unemployment,
      next_follow_up_date,
      phone,
      email,
      address,
      website,
      industry,
      notes
    } = req.body;
    
    let finalReportedUnemployment = reported_unemployment || "No";
    if (String(status || "").trim().toLowerCase() === "submitted") {
      finalReportedUnemployment = "Yes";
    }

    const [saved]= await pool.query(
      `
        UPDATE recruiter_tracker
        SET
          date_contacted = ?,
          recruiter_name = ?,
          company = ?,
          role_level = ?,
          role_type = CASE WHEN ? THEN ? ELSE role_type END,
          role_category = CASE WHEN ? THEN ? ELSE role_category END,
          stage_entered_at = CASE WHEN ? AND NOT (hiring_stage <=> ?) THEN IF(? IS NULL, NULL, UTC_TIMESTAMP()) ELSE stage_entered_at END,
          interview_date = CASE WHEN ? THEN ? WHEN ? AND NOT (hiring_stage <=> ?) THEN NULL ELSE interview_date END,
          hiring_stage = CASE WHEN ? THEN ? ELSE hiring_stage END,
          position_status = CASE WHEN ? THEN ? ELSE position_status END,
          location = ?,
          comp_range = ?,
          status = CASE WHEN ? THEN ? ELSE status END,
          relationship_status = ?,
          reported_to_unemployment = CASE WHEN ? THEN ? ELSE reported_to_unemployment END,
          follow_up_date = CASE WHEN ? THEN ? ELSE follow_up_date END,
          phone = ?,
          email = ?,
          address = ?,
          website = ?,
          industry = CASE WHEN ? THEN ? ELSE industry END,
          notes = ?,
          entered_by = CASE WHEN ? THEN ? ELSE entered_by END
          ${enhanced?", "+Object.keys(extras(req)).map(k=>k+" = ?").join(", "):""}
          ${enhanced&&req.body.log_follow_up==="yes"?", follow_up_count=follow_up_count+1,last_follow_up_date=?,expected_decision_date=NULL,follow_up_override=NULL":""}
        WHERE id = ? ${enhanced&&req.body.workflow_version!=null?"AND workflow_version=?":""}
      `,
      [
        date_contacted || null,
        recruiter_name || null,
        company || null,
        role_level || null,
        Object.hasOwn(req.body,'role_type'), role_type || null,
        Object.hasOwn(workflow.values,'role_category'), role_category ?? null,
        Object.hasOwn(workflow.values,'hiring_stage'), hiring_stage ?? null, hiring_stage ?? null,
        Object.hasOwn(workflow.values,'interview_date'), req.body.interview_date ?? null,
        Object.hasOwn(workflow.values,'hiring_stage'), hiring_stage ?? null,
        Object.hasOwn(workflow.values,'hiring_stage'), hiring_stage ?? null,
        Object.hasOwn(workflow.values,'position_status'), position_status ?? null,
        location || null,
        comp_range || null,
        Object.hasOwn(req.body,'status'), status || null,
        relationship_status || null,
        Object.hasOwn(req.body,'reported_unemployment') || String(status||'').trim().toLowerCase()==='submitted',
        finalReportedUnemployment,
        Object.hasOwn(req.body,"next_follow_up_date"), next_follow_up_date || null,
        phone || null,
        email || null,
        address || null,
        website || null,
        Object.hasOwn(req.body, "industry"), industry || null,
        notes || null,
        Object.hasOwn(workflow.values, 'entered_by')&&!enhanced, workflow.values.entered_by ?? null,
        ...(enhanced?Object.values(extras(req)):[]),
        ...(enhanced&&req.body.log_follow_up==='yes'?[today()]:[]),
        id,...(enhanced&&req.body.workflow_version!=null?[req.body.workflow_version]:[])
      ]
    );

    if(enhanced&&!saved.affectedRows)return res.status(409).json({error:"Contact changed. Reload before saving."});
    res.json({ message: "Contact updated successfully" });
  } catch (error) {
    console.error("PUT /api/contacts/:id failed:", error);
    res.status(500).json({ error: "Failed to update contact" });
  }
});

    app.put("/api/analytics/heartbeat", async (req, res) => {
      try {
        const { session_id, page_path, seconds } = req.body;

        if (!session_id || !page_path || typeof seconds !== "number") {
          return res.status(400).json({ error: "Invalid heartbeat payload" });
        }

        await pool.query(
          `
      UPDATE visitor_analytics
      SET
        last_seen = NOW(),
        time_spent_seconds = time_spent_seconds + ?
      WHERE session_id = ? AND page_path = ?
      `,
          [seconds, session_id, page_path]
        );

        await pool.query(
          `
      INSERT INTO analytics_heartbeat_events (
        session_id,
        page_path,
        event_time,
        seconds
      )
      VALUES (?, ?, NOW(), ?)
      `,
          [session_id, page_path, seconds]
        );

        res.status(200).json({ success: true });
      } catch (error) {
        console.error("Heartbeat update failed:", error);
        res.status(500).json({ error: "Heartbeat failed" });
      }
    });

app.patch("/api/contacts/:id/interview-status", requireAdmin, async (req, res) => {
  if (rejectDemoWrite(res)) return;
  const { stage, previousStatus, status } = req.body;
  if (!INTERVIEW_STAGES.includes(stage) || !POSITION_STATUSES.includes(status) ||
      (previousStatus !== null && typeof previousStatus !== "string")) {
    return res.status(400).json({ error: "Invalid interview status update" });
  }
  try {
    if (isCIMode()) {
      const contact = inMemoryContacts.find(row => row.id === Number(req.params.id));
      if (contact?.hiring_stage === stage && (contact.position_status ?? null) === previousStatus) {
        contact.position_status = status;
        return res.sendStatus(204);
      }
    } else {
      const [result] = await pool.query("UPDATE recruiter_tracker SET position_status = ?"+(enhanced?",updated_by=?":"")+" WHERE id = ? AND hiring_stage = ? AND position_status <=> ?",
        [status,...(enhanced?[extras(req).updated_by]:[]), req.params.id, stage, previousStatus]);
      if (result.affectedRows) return res.sendStatus(204);
    }
    return res.status(409).json({ error: "The contact changed. Reload and try again." });
  } catch (error) {
    console.error("Interview status update failed:", error.code);
    return res.status(500).json({ error: "Could not update position status" });
  }
});

app.delete("/api/contacts/:id", requireAuth, async (req, res) => {
  if (rejectDemoWrite(res)) return;

  try {


    // ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‹Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â° CI shortcut (no DB)
    if (isCIMode()) {
      const id = Number(req.params.id);
      inMemoryContacts = inMemoryContacts.filter((c) => c.id !== id);
      return res.json({ message: "Contact deleted successfully" });
    }

    const { id } = req.params;

    await pool.query(
      `
      DELETE FROM recruiter_tracker
      WHERE id = ?
      `,
      [id]
    );

    res.json({ message: "Contact deleted successfully" });
  } catch (error) {
    console.error("DELETE /api/contacts/:id failed:", error);
    res.status(500).json({ error: "Failed to delete contact" });
  }
});

app.put("/api/validation-runs/:id/complete", requireAdmin, async (req, res) => {
    if (rejectDemoWrite(res)) return;
      try {
        const { id } = req.params;
        const { status, notes } = req.body;

        const [rows] = await pool.query(
          `SELECT started_at FROM validation_runs WHERE id = ?`,
          [id]
        );

        if (!rows.length) {
          return res.status(404).json({ error: "Validation run not found." });
        }

        const startedAt = new Date(rows[0].started_at);
        const completedAt = new Date();
        const durationMs = completedAt.getTime() - startedAt.getTime();

        await pool.query(
          `
      UPDATE validation_runs
      SET
        status = ?,
        completed_at = NOW(),
        duration_ms = ?,
        notes = COALESCE(?, notes)
      WHERE id = ?
      `,
          [status, durationMs, notes || null, id]
        );

        res.json({ message: "Validation run completed." });
      } catch (error) {
        console.error("PUT /api/validation-runs/:id/complete failed:", error);
        res.status(500).json({ error: "Failed to complete validation run." });
      }
    });

async function startDemoRefresh(triggerSource = "WEEKLY_REPORT") {
  await verifyDemoDatabase();

  const [result] = await pool.query(
    `
      INSERT INTO demo_refresh_history
        (status, trigger_source)
      VALUES
        ('STARTED', ?)
    `,
    [triggerSource]
  );

  return result.insertId;
}

async function completeDemoRefresh(refreshId, rowsSynced = 0, notes = null) {
  await pool.query(
    `
      UPDATE demo_refresh_history
      SET
        completed_at = NOW(),
        status = 'COMPLETED',
        rows_synced = ?,
        notes = ?
      WHERE id = ?
    `,
    [rowsSynced, notes, refreshId]
  );
}

async function syncDemoRefreshHistory() {
  await verifyDemoDatabase();

  const [rows] = await pool.query(`
    SELECT *
    FROM demo_refresh_history
    ORDER BY id
  `);

  const [fields] = await pool.query(`
    SHOW COLUMNS FROM demo_refresh_history
  `);

  const historyFields = fields.map((field) => ({
    name: field.Field
  }));

  const demoConnection = await demoPool.getConnection();

  try {
    await demoConnection.beginTransaction();

    await demoConnection.query("DELETE FROM demo_refresh_history");

    const historyInsert = buildBulkInsert(
      "demo_refresh_history",
      historyFields,
      rows
    );

    if (historyInsert) {
      await demoConnection.query(
        historyInsert.sql,
        historyInsert.values
      );
    }

    await demoConnection.commit();
  } catch (error) {
    await demoConnection.rollback();
    throw error;
  } finally {
    demoConnection.release();
  }
}

async function failDemoRefresh(refreshId, notes = null) {
  await pool.query(
    `
      UPDATE demo_refresh_history
      SET
        completed_at = NOW(),
        status = 'FAILED',
        notes = ?
      WHERE id = ?
    `,
    [notes, refreshId]
  );
}

function buildBulkInsert(tableName, fields, rows) {
  if (!rows.length) {
    return null;
  }

  const columns = fields
    .map((field) => `\`${field.name}\``)
    .join(", ");

  const rowPlaceholder =
    `(${fields.map(() => "?").join(", ")})`;

  const placeholders =
    rows.map(() => rowPlaceholder).join(", ");

  const values = rows.flatMap((row) =>
    fields.map((field) => row[field.name])
  );

  return {
    sql: `
      INSERT INTO \`${tableName}\`
        (${columns})
      VALUES
        ${placeholders}
    `,
    values
  };
}

async function syncLiveToDemo() {
  await verifyDemoDatabase();

  // Read the authoritative snapshot from LIVE first.
  const [contacts, contactFields] =
    await pool.query("SELECT * FROM recruiter_tracker");

  const [reports, reportFields] =
    await pool.query("SELECT * FROM weekly_reports");

  const [reportContacts, reportContactFields] =
    await pool.query("SELECT * FROM report_job_contacts");

  const demoConnection = await demoPool.getConnection();

  try {
    await demoConnection.beginTransaction();

    // Remove child records first to preserve referential integrity.
    await demoConnection.query(
      "DELETE FROM report_job_contacts"
    );

    await demoConnection.query(
      "DELETE FROM weekly_reports"
    );

    await demoConnection.query(
      "DELETE FROM recruiter_tracker"
    );

    // Copy parent/business data first.
    const demoContacts = contacts.map((contact) => ({
      ...contact,
      notes: null
    }));

    const contactsInsert =
      buildBulkInsert(
        "recruiter_tracker",
        contactFields,
        demoContacts
      );

    if (contactsInsert) {
      await demoConnection.query(
        contactsInsert.sql,
        contactsInsert.values
      );
    }

    const reportsInsert =
      buildBulkInsert(
        "weekly_reports",
        reportFields,
        reports
      );

    if (reportsInsert) {
      await demoConnection.query(
        reportsInsert.sql,
        reportsInsert.values
      );
    }

    const reportContactsInsert =
      buildBulkInsert(
        "report_job_contacts",
        reportContactFields,
        reportContacts
      );

    if (reportContactsInsert) {
      await demoConnection.query(
        reportContactsInsert.sql,
        reportContactsInsert.values
      );
    }

    // Verify destination counts before COMMIT.
    const [[demoContactCount]] =
      await demoConnection.query(
        "SELECT COUNT(*) AS count FROM recruiter_tracker"
      );

    const [[demoReportCount]] =
      await demoConnection.query(
        "SELECT COUNT(*) AS count FROM weekly_reports"
      );

    const [[demoReportContactCount]] =
      await demoConnection.query(
        "SELECT COUNT(*) AS count FROM report_job_contacts"
      );

    if (
      demoContactCount.count !== contacts.length ||
      demoReportCount.count !== reports.length ||
      demoReportContactCount.count !== reportContacts.length
    ) {
      throw new Error(
        "DEMO synchronization verification failed: destination row counts do not match LIVE."
      );
    }

    await demoConnection.commit();

    return (
      contacts.length +
      reports.length +
      reportContacts.length
    );
  } catch (error) {
    await demoConnection.rollback();
    throw error;
  } finally {
    demoConnection.release();
  }
}
app.post("/api/demo-refresh", requireAdmin, async (req, res) => {
  if (APP_ENV !== "production" || !environment.demoSyncEnabled || !demoPool) {
    return res.status(403).json({ error: "DEMO synchronization is not authorized." });
  }
  let refreshId = null;

  try {
    const isAdmin = req.session?.user?.role === "admin";

    if (!isAdmin) {
      return res.status(403).json({
        error: "Admin access required."
      });
    }

    if (IS_SANDBOX) {
      return res.status(403).json({
        error: "Demo refresh cannot be initiated from DEMO."
      });
    }

    refreshId = await startDemoRefresh("MANUAL");

    const rowsSynced = await syncLiveToDemo();

    await completeDemoRefresh(
      refreshId,
      rowsSynced,
      "Triggered manually by administrator"
    );

    await syncDemoRefreshHistory();

    console.log(
      `Manual Demo refresh completed: refreshId=${refreshId}, rowsSynced=${rowsSynced}`
    );

    return res.status(200).json({
      message: "Demo refresh completed successfully",
      refreshId,
      rowsSynced
    });
  } catch (error) {
    console.error("Manual Demo refresh failed:", error);

    if (refreshId) {
      try {
        await failDemoRefresh(refreshId, error.message);
      } catch (historyError) {
        console.error(
          "Failed to record Demo refresh failure:",
          historyError
        );
      }
    }

    return res.status(500).json({
      error: "Demo refresh failed"
    });
  }
});

app.get("/api/demo-refresh/latest", requireAuth, async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT
        id,
        started_at,
        completed_at,
        status,
        trigger_source,
        rows_synced,
        notes
      FROM demo_refresh_history
      WHERE status = 'COMPLETED'
      ORDER BY completed_at DESC
      LIMIT 1
    `);

    if (!rows.length) {
      return res.json({
        refresh: null
      });
    }

    res.json({
      refresh: rows[0]
    });
  } catch (error) {
    console.error("Failed to retrieve latest demo refresh:", error);

    res.status(500).json({
      error: "Failed to retrieve latest demo refresh"
    });
  }
});

    app.post("/api/reports", requireAuth, async (req, res) => {
  if (rejectDemoWrite(res)) return;

  let connection;
  try {
    connection = await pool.getConnection();

        const { selectedIds = [] } = req.body;
        const uniqueIds = [...new Set(selectedIds.map(Number))];

        if (uniqueIds.length !== 4) {
          return res.status(400).json({
            error: "Selected employers must be unique."
          });
        }
	
        await connection.beginTransaction();

        const [reportResult] = await connection.query(
          `
	  INSERT INTO weekly_reports (week_start, week_end, submitted, submitted_at)
	  VALUES (?, ?, 1, NOW())
	  `,
          [getWeekStart(), getWeekEnd()]
        );

        const reportId = reportResult.insertId;

        const placeholders = uniqueIds.map(() => "(?, ?)").join(", ");
        const values = uniqueIds.flatMap((id) => [reportId, id]);

        await connection.query(
          `
      INSERT INTO report_job_contacts (report_id, recruiter_tracker_id)
      VALUES ${placeholders}
      `,
          values
        );

        const updatePlaceholders = uniqueIds.map(() => "?").join(", ");

        await connection.query(
          `
	  UPDATE recruiter_tracker
	  SET
		reported_to_unemployment = 'Yes',
		follow_up_date = CURDATE()
	  WHERE id IN (${updatePlaceholders})
	  `,
          uniqueIds
        );

    await connection.commit();

    let refreshId = null;

if (APP_ENV === "production" && environment.demoSyncEnabled && demoPool) {
    try {
      refreshId = await startDemoRefresh("WEEKLY_REPORT");

// Refresh the read-only DEMO business-data snapshot from LIVE.
    const rowsSynced = await syncLiveToDemo();

  await completeDemoRefresh(
    refreshId,
    rowsSynced,
    `Triggered by weekly report ${reportId}`
  );

  await syncDemoRefreshHistory();

  console.log(
      `Demo refresh completed: refreshId=${refreshId}, reportId=${reportId}, rowsSynced=${rowsSynced}`
    );
  } catch (refreshError) {
    console.error("Demo refresh trigger failed:", refreshError);

    if (refreshId) {
      try {
        await failDemoRefresh(refreshId, refreshError.message);
      } catch (historyError) {
        console.error(
          "Failed to record demo refresh failure:",
          historyError
        );
      }
    }
  }
}

        res.status(201).json({
          message: "Weekly report generated successfully",
          reportId
        });
      } catch (error) {
        if (connection) {
          try {
            await connection.rollback();
          } catch (rollbackError) {
            console.error("Weekly report rollback failed:", rollbackError);
          }
        }
        console.error("POST /api/reports failed:", error);
        res.status(500).json({ error: "Failed to generate weekly report" });
      } finally {
        if (connection) connection.release();
      }
    });

    app.get("/api/analytics/summary", requireAuth, async (req, res) => {
      try {
        const [[totals]] = await pool.query(
          `
      SELECT
        COUNT(*) AS total_visits,
        COUNT(DISTINCT session_id) AS unique_visitors,
        COALESCE(SUM(time_spent_seconds), 0) AS total_time_spent_seconds,
        COALESCE(ROUND(AVG(time_spent_seconds), 2), 0) AS avg_time_spent_seconds,
        MAX(last_seen) AS last_visitor
      FROM visitor_analytics
      WHERE last_seen >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
        AND last_seen < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 1 MONTH)
      ` );

        const [pages] = await pool.query(
          `
      SELECT
        page_path,
        COUNT(*) AS visits,
        COUNT(DISTINCT session_id) AS unique_visitors,
        COALESCE(SUM(time_spent_seconds), 0) AS total_time_spent_seconds,
        COALESCE(ROUND(AVG(time_spent_seconds), 2), 0) AS avg_time_spent_seconds
      FROM visitor_analytics
      WHERE first_seen >= DATE_FORMAT(CURDATE(), '%Y-%m-01')
        AND first_seen < DATE_ADD(DATE_FORMAT(CURDATE(), '%Y-%m-01'), INTERVAL 1 MONTH)
      GROUP BY page_path
      ORDER BY visits DESC
      `
        );

        res.status(200).json({ totals, pages });
      } catch (error) {
        console.error("GET /api/analytics/summary failed:", error);
        res.status(500).json({ error: "Failed to load analytics summary." });
      }
    });

    function isValidSessionId(value) {
      return typeof value === "string" && value.trim().length >= 10 && value.trim().length <= 100;
    }

    app.post("/api/analytics/start", async (req, res) => {
      try {
        const { session_id, page_path } = req.body;

        if (!isValidSessionId(session_id) || !page_path) {
          return res.status(400).json({ error: "session_id and page_path are required." });
        }

      await pool.query(
        `
        INSERT INTO visitor_analytics (
          session_id,
          page_path,
          first_seen,
          last_seen,
          time_spent_seconds
        )
        VALUES (?, ?, NOW(), NOW(), 0)
        ON DUPLICATE KEY UPDATE
          last_seen = NOW()
        `,
        [session_id.trim(), page_path]
      );
        res.status(200).json({ success: true });
      } catch (error) {
        console.error("POST /api/analytics/start failed:", {
          message: error.message,
          code: error.code,
          errno: error.errno,
          sqlMessage: error.sqlMessage,
          sqlState: error.sqlState,
          sql: error.sql
        });

        res.status(500).json({ error: "Failed to start analytics session." });
      }
    });

    function mapBranchToEnvironment(branch = "") {
  switch (branch) {
    case "main":
      return "PROD";
    case "demo":
      return "DEMO";
    case "qa":
      return "QA";
    case "develop":
      return "DEV";
    default:
      return branch.toUpperCase() || "UNKNOWN";
  }
}

    app.get("/api/analytics/session-trend", requireAuth, createSessionTrendHandler(pool));

    app.get("/api/analytics/active-users", requireAuth, async (req, res) => {
      try {
        const [dbCheck] = await pool.query("SELECT DATABASE() AS db");
        console.log("ACTIVE USERS DB:", dbCheck);

        const activeCutoff = new Date(
          Date.now() - ACTIVE_THRESHOLD_MINUTES * 60 * 1000
        );

        const [rows] = await pool.query(
          `
          SELECT COUNT(DISTINCT session_id) AS active_users
          FROM visitor_analytics
          WHERE last_seen >= ?
          `,
          [activeCutoff]
        );

        res.status(200).json({
          active_users: rows[0]?.active_users ?? 0
        });
      } catch (error) {
        console.error("GET /api/analytics/active-users failed:", error);
        res.status(500).json({ error: error.message });
      }
    });

    app.get("/api/analytics/stale-sessions", requireAuth, async (req, res) => {
      try {
        const [dbCheck] = await pool.query("SELECT DATABASE() AS db");
        console.log("STALE SESSIONS DB:", dbCheck);

        const staleCutoff = new Date(
          Date.now() - STALE_THRESHOLD_MINUTES * 60 * 1000
        );

        const [rows] = await pool.query(
          `
          SELECT COUNT(DISTINCT session_id) AS stale_sessions
          FROM visitor_analytics
          WHERE last_seen < ?
          `,
          [staleCutoff]
        );

        res.status(200).json({
          stale_sessions: rows[0]?.stale_sessions ?? 0
        });
      } catch (error) {
        console.error("GET /api/analytics/stale-sessions failed:", error);
        res.status(500).json({ error: error.message });
      }
    });

    app.get("/api/companies/search", requireAuth, async (req, res) => {
      try {
        const q = String(req.query.q || "").trim();

        if (q.length < 2) {
          return res.json([]);
        }

        const [rows] = await pool.query(
          `
          SELECT DISTINCT company
          FROM recruiter_tracker
          WHERE company IS NOT NULL
            AND TRIM(company) LIKE CONCAT('%', TRIM(?), '%')
          ORDER BY company ASC
          LIMIT 10
          `,
          [q]
        );

        res.json(rows.map((row) => row.company));
      } catch (error) {
        console.error("GET /api/companies/search failed:", error);
        res.status(500).json({ error: "Failed to search companies." });
      }
    });

    app.get("/api/companies/details", requireAuth, async (req, res) => {
      try {
        const company = (req.query.company || "").trim();

        if (!company) {
          return res.status(400).json({ error: "Company is required." });
        }

        const [rows] = await pool.query(
          `
      SELECT
        id,
        date_contacted,
        recruiter_name,
        company,
        role_level,
        role_type,
        role_category,
        hiring_stage,
        position_status,
        location,
        comp_range,
        status,
        relationship_status,
        phone,
        email,
        address,
        website,
        industry,
        notes
      FROM recruiter_tracker
      WHERE TRIM(company) = TRIM(?)
      ORDER BY id DESC
      LIMIT 1
      `,
          [company]
        );

        if (!rows.length) {
          return res.status(404).json({ error: "No company record found." });
        }

        const { notes, ...publicContact } = rows[0];
        res.json(IS_SANDBOX ? publicContact : rows[0]);
      } catch (error) {
        console.error("GET /api/companies/details failed:", error);
        res.status(500).json({ error: "Failed to fetch company details." });
      }
    });

    app.get("/hello", (req, res) => {
      res.send("hello");
    });

    app.get("/db-ping", requireAdmin, async (req, res) => {
      try {
        const [rows] = await pool.query("SELECT 1 AS ok");
        res.json(rows[0]);
      } catch (err) {
        console.error("db-ping failed:", err);
        res.status(500).json({
          error: err.message,
          code: err.code,
          errno: err.errno
        });
      }
    });


app.get("/debug-src", requireAdmin, async (req, res) => {
  try {
    const files = await fs.readdir(__dirname);
    res.json(files);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/env-check", requireAdmin, (_req, res) => {
  res.json({ app_env: APP_ENV, database: DB_NAME, demo_sync_enabled: environment.demoSyncEnabled });
});

app.use((req, res) => {
  res.sendFile(path.join(__dirname, "../ui/index.html"));
});

export { app };

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const bindHost = APP_ENV === "dev" || APP_ENV === "test" ? "127.0.0.1" : "0.0.0.0";
  app.listen(PORT, bindHost, () => {
    console.log(`Server running on port ${PORT}`);
    if (["production","qa"].includes(APP_ENV) && (enhanced||process.env.CONTACT_GHOSTING_ENABLED === "true")) {
      const ageContacts = () => (enhanced?refresh(pool):ageAwaitingContacts(pool))
        .catch(error => console.error("Contact aging failed:", error.code));
      void ageContacts();
      setInterval(ageContacts, 60 * 60 * 1000).unref();
    }
  });
}
