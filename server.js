import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import crypto from "crypto";

dotenv.config();

const app = express();

// IMPORTANT: для webhook нужно raw body, поэтому делаем так:
app.use("/api/coinbase/webhook", express.raw({ type: "application/json" }));
app.use(express.json());
app.use(cors({ origin: true }));

const COINBASE_API_KEY = process.env.COINBASE_API_KEY; // токен Commerce
const WEBHOOK_SHARED_SECRET = process.env.COINBASE_WEBHOOK_SHARED_SECRET;

if (!COINBASE_API_KEY) console.warn("⚠️ Missing COINBASE_API_KEY");
if (!WEBHOOK_SHARED_SECRET) console.warn("⚠️ Missing COINBASE_WEBHOOK_SHARED_SECRET");

// 1) create checkout (charge)
app.post("/api/checkout", async (req, res) => {
  try {
    const { plan } = req.body || {};
    // твой один товар:
    const amount = "5.00";
    const name = "Lifetime Access";
    const description = "One-time payment. Lifetime access.";

    // куда вернуть после оплаты:
    const successUrl = process.env.SUCCESS_URL || "http://localhost:3000/#/success";
    const cancelUrl = process.env.CANCEL_URL || "http://localhost:3000/#/cancel";

    const chargeBody = {
      name,
      description,
      local_price: { amount, currency: "USD" },
      pricing_type: "fixed_price",
      metadata: {
        plan: plan || "lifetime",
        // можно добавить userId, email, etc
      },
      redirect_url: successUrl,
      cancel_url: cancelUrl,
    };

    const r = await fetch("https://api.commerce.coinbase.com/charges", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CC-Api-Key": COINBASE_API_KEY,
        "X-CC-Version": "2018-03-22",
      },
      body: JSON.stringify(chargeBody),
    });

    const data = await r.json();

    if (!r.ok) {
      return res.status(400).json({ ok: false, error: data });
    }

    // hosted_url — страница оплаты coinbase
    const hostedUrl = data?.data?.hosted_url;
    const chargeCode = data?.data?.code;

    return res.json({ ok: true, pay_url: hostedUrl, charge_code: chargeCode });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e?.message || e) });
  }
});

// 2) webhook — подтверждение оплаты
app.post("/api/coinbase/webhook", (req, res) => {
  try {
    const signature = req.headers["x-cc-webhook-signature"];
    const payload = req.body; // raw buffer

    if (!signature || !WEBHOOK_SHARED_SECRET) {
      return res.status(400).send("Missing signature/secret");
    }

    const computed = crypto
      .createHmac("sha256", WEBHOOK_SHARED_SECRET)
      .update(payload)
      .digest("hex");

    if (computed !== signature) {
      return res.status(400).send("Invalid signature");
    }

    const event = JSON.parse(payload.toString("utf8"));

    // События:
    // event.type: "charge:confirmed", "charge:failed", etc.
    const type = event?.event?.type;
    const charge = event?.event?.data;

    console.log("✅ Webhook:", type, "code:", charge?.code);

    if (type === "charge:confirmed") {
      // ТУТ: отметить оплату в БД / выдать доступ
      // charge.metadata.plan, charge.code, pricing, payments, ...
    }

    return res.status(200).send("ok");
  } catch (e) {
    console.error(e);
    return res.status(400).send("Webhook error");
  }
});

const port = process.env.PORT || 4000;
app.listen(port, () => console.log("Backend listening on", port));
