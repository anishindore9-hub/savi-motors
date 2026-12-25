const { onCall, HttpsError } = require("firebase-functions/v2/https");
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
