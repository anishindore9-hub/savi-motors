const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { onValueWritten } = require("firebase-functions/v2/database");
const { getMessaging } = require("firebase-admin/messaging");
const crypto = require("crypto");
const { defineSecret } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getDatabase } = require("firebase-admin/database");

initializeApp();

const CUVORA_API_TOKEN = defineSecret("CUVORA_API_TOKEN");
const OWNER_UIDS = new Set([
  "Yr1zFVxBzGcxhk7RTXNaKDRphul2",
  "op3aG9sQv9Y2tv6DBj0sAMJ3XQ42"
]);

exports.vehicleQuickSearch = onCall(
  {
    region: "asia-south1",
    secrets: [CUVORA_API_TOKEN],
    timeoutSeconds: 30,
    memory: "256MiB"
  },
  async (request) => {
    if (!request.auth || !request.auth.uid) {
      throw new HttpsError("unauthenticated", "कृपया आधी Login करा.");
    }

    const uid = request.auth.uid;
    let allowed = OWNER_UIDS.has(uid);

    if (!allowed) {
      const staffSnap = await getDatabase().ref("staffUsers/" + uid).get();
      const profile = staffSnap.val();
      allowed = !!profile && profile.active !== false;
    }

    if (!allowed) {
      throw new HttpsError("permission-denied", "ही सुविधा फक्त Admin आणि सक्रिय Staff साठी आहे.");
    }

    const rcNumber = String(request.data && request.data.rcNumber || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");

    if (!/^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{1,4}$/.test(rcNumber)) {
      throw new HttpsError("invalid-argument", "योग्य वाहन नोंदणी क्रमांक टाका.");
    }

    let upstream;
    try {
      upstream = await fetch("https://api.cuvora.com/car/v2/details/quickSearch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Authorization": "Bearer " + CUVORA_API_TOKEN.value()
        },
        body: JSON.stringify({ rcNumber }),
        signal: AbortSignal.timeout(20000)
      });
    } catch (error) {
      console.error("Vehicle provider request failed:", error.name);
      throw new HttpsError("unavailable", "वाहन माहिती सेवा सध्या उपलब्ध नाही.");
    }

    let payload;
    try {
      payload = await upstream.json();
    } catch (_) {
      throw new HttpsError("data-loss", "वाहन सेवा योग्य प्रतिसाद देत नाही.");
    }

    if (!upstream.ok) {
      console.warn("Vehicle provider returned HTTP", upstream.status);
      if (upstream.status === 401 || upstream.status === 403) {
        throw new HttpsError("failed-precondition", "वाहन API ची अधिकृतता तपासणे आवश्यक आहे.");
      }
      if (upstream.status === 404) {
        throw new HttpsError("not-found", "या वाहनाची माहिती मिळाली नाही.");
      }
      throw new HttpsError("unavailable", "वाहन माहिती मिळवता आली नाही.");
    }

    if (!payload || payload.status !== "success" || !payload.data) {
      throw new HttpsError("not-found", "या वाहनाची माहिती उपलब्ध नाही.");
    }

    return { status: "success", data: payload.data };
  }
);


// Native Android FCM device registration. The Firebase ID token is verified
// server-side; only the two owners and active Staff accounts may register.
exports.registerDeviceToken = onRequest(
  { region: "asia-south1", maxInstances: 10 },
  async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

    try {
      const authorization = String(req.get("authorization") || "");
      const match = authorization.match(/^Bearer (.+)$/i);
      if (!match) return res.status(401).json({ error: "Authentication required" });

      const decoded = await getAuth().verifyIdToken(match[1]);
      const uid = decoded.uid;
      let role = OWNER_UIDS.has(uid) ? "admin" : null;

      if (!role) {
        const staffSnap = await getDatabase().ref("staffUsers/" + uid).get();
        const profile = staffSnap.val();
        if (profile && profile.active !== false) role = "staff";
      }
      if (!role) return res.status(403).json({ error: "Admin or active Staff access required" });

      const token = String(req.body && req.body.token || "").trim();
      if (token.length < 40 || token.length > 4096) {
        return res.status(400).json({ error: "Invalid FCM token" });
      }

      const tokenId = crypto.createHash("sha256").update(token).digest("hex");
      await getDatabase().ref("deviceTokens/" + uid + "/" + tokenId).set({
        token,
        role,
        updatedAt: Date.now()
      });
      return res.status(200).json({ ok: true });
    } catch (error) {
      console.error("FCM token registration failed:", error.message);
      return res.status(401).json({ error: "Could not verify account" });
    }
  }
);

async function sendSaviPushToUsers(userIds, title, body) {
  const uniqueIds = [...new Set(userIds)].filter(Boolean);
  for (const uid of uniqueIds) {
    if (!OWNER_UIDS.has(uid)) {
      const staffSnap = await getDatabase().ref("staffUsers/" + uid).get();
      const profile = staffSnap.val();
      if (!profile || profile.active === false) continue;
    }

    const tokenSnap = await getDatabase().ref("deviceTokens/" + uid).get();
    const tokenRows = Object.values(tokenSnap.val() || {});
    const tokens = [...new Set(tokenRows.map(row => row && row.token).filter(Boolean))].slice(0, 500);
    if (!tokens.length) continue;

    const response = await getMessaging().sendEachForMulticast({
      tokens,
      notification: { title, body },
      android: {
        priority: "high",
        notification: {
          channelId: "savi_updates",
          sound: "default",
          defaultVibrateTimings: true
        }
      },
      data: { source: "savi-motors" }
    });

    const invalid = [];
    response.responses.forEach((result, index) => {
      if (!result.success && result.error &&
          ["messaging/registration-token-not-registered", "messaging/invalid-registration-token"].includes(result.error.code)) {
        invalid.push(tokens[index]);
      }
    });
    if (invalid.length) {
      const updates = {};
      for (const token of invalid) {
        const id = crypto.createHash("sha256").update(token).digest("hex");
        updates[id] = null;
      }
      await getDatabase().ref("deviceTokens/" + uid).update(updates);
    }
  }
}

// New Staff messages, assigned tasks and work records generate push alerts.
// Existing records are not replayed: only IDs absent from the previous value
// are considered, which avoids duplicate pushes when the full workspace syncs.
exports.notifyAdminAndStaff = onValueWritten(
  { ref: "/staffWorkspace/staffData/{uid}", region: "asia-south1", maxInstances: 10 },
  async (event) => {
    const before = event.data.before.val() || {};
    const after = event.data.after.val() || {};
    const uid = event.params.uid;
    const categories = [
      "messages", "tasks", "advances", "expenses", "repayments", "attendance",
      "cashClosing", "salary", "commission", "cashReceived", "visits",
      "leaveRequests", "workPhotos", "enquiries", "activity"
    ];
    const adminTargets = [...OWNER_UIDS];

    for (const key of categories) {
      const oldRows = Array.isArray(before[key]) ? before[key] : [];
      const newRows = Array.isArray(after[key]) ? after[key] : [];
      const oldIds = new Set(oldRows.map(row => row && row.id).filter(id => id !== undefined && id !== null).map(String));

      for (const row of newRows) {
        if (!row || row.id === undefined || row.id === null || oldIds.has(String(row.id))) continue;
        const isTask = key === "tasks";
        const fromAdmin = isTask || row.fromAdmin === true;
        const title = isTask ? "SAVI MOTORS · नवीन काम" : (fromAdmin ? "SAVI MOTORS · Admin सूचना" : "SAVI MOTORS · नवीन Staff सूचना");
        const bodyText = String(row.message || row.title || row.note || row.reason || row.category || key).trim();
        const body = bodyText.slice(0, 150) || "नवीन सूचना आली आहे.";
        const targets = fromAdmin ? [uid] : adminTargets;
        await sendSaviPushToUsers(targets, title, body);
      }
    }
  }
);
