const { initializeApp, cert } = require("firebase-admin/app");
const { getDatabase } = require("firebase-admin/database");
const { getMessaging } = require("firebase-admin/messaging");

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
const app = initializeApp({
  credential: cert(serviceAccount),
  databaseURL: "https://savi-motors-default-rtdb.asia-southeast1.firebasedatabase.app"
});

const db = getDatabase(app);
const messaging = getMessaging(app);
const OWNER_UIDS = [
  "Yr1zFVxBzGcxhk7RTXNaKDRphul2",
  "op3aG9sQv9Y2tv6DBj0sAMJ3XQ42"
];
const CATEGORIES = [
  "tasks", "messages", "attendance", "expenses", "advances", "repayments",
  "cashReceived", "cashClosing", "salary", "commission", "visits",
  "leaveRequests", "workPhotos", "enquiries"
];
const STAFF_DIRECTED = new Set(["tasks", "salary", "commission", "cashReceived", "cashClosing"]);

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value)
      .filter(k => k !== "readByAdmin" && k !== "readByStaff")
      .sort()
      .map(k => [k, stable(value[k])]));
  }
  return value;
}

function fingerprint(item) {
  return JSON.stringify(stable(item));
}

function notificationText(category, item) {
  if (category === "tasks") return {
    title: "नवीन काम मिळाले",
    body: String(item.title || item.note || "SAVI MOTORS मध्ये नवीन काम दिले आहे.")
  };
  if (category === "messages") return {
    title: "नवीन संदेश",
    body: String(item.message || "SAVI MOTORS मध्ये नवीन संदेश आला आहे.")
  };
  const labels = {
    attendance: "Staff उपस्थिती नोंद",
    expenses: "Staff खर्चाची नवीन नोंद",
    advances: "उचल/Advance ची नवीन नोंद",
    repayments: "परतफेडीची नवीन नोंद",
    cashReceived: "रक्कम मिळाल्याची नोंद",
    cashClosing: "Cash closing ची नोंद",
    salary: "पगाराची नोंद",
    commission: "कमिशनची नोंद",
    visits: "नवीन भेट नोंद",
    leaveRequests: "रजेची विनंती",
    workPhotos: "नवीन कामाचा फोटो",
    enquiries: "नवीन चौकशी"
  };
  const detail = item.note || item.category || item.title || "";
  return { title: labels[category] || "नवीन अपडेट", body: String(detail || "SAVI MOTORS मध्ये नवीन अपडेट आले आहे.") };
}

async function tokensFor(uid, staffData) {
  const entries = staffData?.[uid]?.deviceTokens || {};
  return Object.entries(entries)
    .filter(([, value]) => value && typeof value.token === "string" && value.token.length > 20)
    .map(([key, value]) => ({ uid, key, token: value.token }));
}

async function sendToUsers(uids, payload, staffData) {
  const all = (await Promise.all([...new Set(uids)].map(uid => tokensFor(uid, staffData)))).flat();
  if (!all.length) return;
  for (let i = 0; i < all.length; i += 500) {
    const batch = all.slice(i, i + 500);
    const response = await messaging.sendEachForMulticast({
      tokens: batch.map(x => x.token),
      notification: payload,
      android: { priority: "high", notification: { channelId: "savi_updates", sound: "default" } },
      data: { title: payload.title, body: payload.body }
    });
    const removals = [];
    response.responses.forEach((result, index) => {
      if (!result.success) {
        const code = result.error?.code || "";
        if (code.includes("registration-token-not-registered") ||
            code.includes("invalid-registration-token")) {
          const entry = batch[index];
          removals.push(db.ref(`staffWorkspace/staffData/${entry.uid}/deviceTokens/${entry.key}`).remove());
        }
      }
    });
    await Promise.all(removals);
  }
}

async function main() {
  const [dataSnap, stateSnap] = await Promise.all([
    db.ref("staffWorkspace/staffData").once("value"),
    db.ref("notificationPollingState").once("value")
  ]);
  const staffData = dataSnap.val() || {};
  const oldState = stateSnap.val();
  const state = oldState || {};
  const isFirstRun = !oldState;
  let changed = false;

  for (const [uid, record] of Object.entries(staffData)) {
    if (!record || typeof record !== "object") continue;
    state[uid] = state[uid] || {};
    for (const category of CATEGORIES) {
      const items = Array.isArray(record[category]) ? record[category] : [];
      const previous = state[uid][category] || {};
      const next = {};
      const newItems = [];

      for (const item of items) {
        if (!item || typeof item !== "object" || !item.id) continue;
        const id = String(item.id);
        const hash = fingerprint(item);
        next[id] = hash;
        if (!isFirstRun && previous[id] !== hash) newItems.push(item);
      }

      // Keep only the latest 300 IDs per category to bound state size.
      const keepIds = Object.keys(next).slice(-300);
      const compact = {};
      for (const id of keepIds) compact[id] = next[id];
      if (JSON.stringify(previous) !== JSON.stringify(compact)) changed = true;
      state[uid][category] = compact;

      for (const item of newItems) {
        const fromAdmin = item.fromAdmin === true || item.sender === "Admin" || STAFF_DIRECTED.has(category);
        const recipients = fromAdmin ? [uid] : OWNER_UIDS;
        const message = notificationText(category, item);
        await sendToUsers(recipients, message, staffData);
      }
    }
  }

  if (isFirstRun || changed) {
    await db.ref("notificationPollingState").set(state);
  }
  console.log(isFirstRun
    ? "Initial notification baseline saved; no old items were sent."
    : "Notification polling completed.");
}

main().then(() => process.exit(0)).catch(error => {
  console.error("Notification polling failed:", error.message);
  process.exit(1);
});
