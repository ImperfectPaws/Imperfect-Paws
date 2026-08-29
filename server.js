require('dotenv').config();

const crypto = require('crypto');
const express = require('express');
const Stripe = require('stripe');
const fetch = require('node-fetch');

const {
  STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET,
  PRINTFUL_API_KEY,
  PRINTFUL_STORE_ID,
  PRINTFUL_AUTO_CONFIRM,
  PORT,
} = process.env;

for (const [name, value] of Object.entries({
  STRIPE_SECRET_KEY,
  STRIPE_WEBHOOK_SECRET,
  PRINTFUL_API_KEY,
})) {
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
}

const stripe = new Stripe(STRIPE_SECRET_KEY);
const app = express();

const PRINTFUL_API_BASE = 'https://api.printful.com';
const AUTO_CONFIRM = PRINTFUL_AUTO_CONFIRM === 'true';

app.get('/', (req, res) => {
  res.send('imperfectpaws fulfillment service is running');
});

app.post(
  '/webhook/stripe',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    let event;
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        req.headers['stripe-signature'],
        STRIPE_WEBHOOK_SECRET
      );
    } catch (err) {
      console.error('Stripe signature verification failed:', err.message);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    if (event.type !== 'checkout.session.completed') {
      return res.status(200).send('ignored');
    }

    try {
      await fulfillOrder(event.data.object);
      res.status(200).send('ok');
    } catch (err) {
      console.error('Fulfillment failed for session', event.data.object.id, err);
      // Non-2xx so Stripe retries the webhook on transient failures.
      res.status(500).send('fulfillment error');
    }
  }
);

app.use(express.json());

async function fulfillOrder(session) {
  const fullSession = await stripe.checkout.sessions.retrieve(session.id, {
    expand: ['line_items.data.price.product', 'customer_details'],
  });

  const items = fullSession.line_items.data.map((li) => {
      const syncVariantId = li.price.nickname ? li.price.nickname.split(':')[1] : null;
    if (!syncVariantId) {
      throw new Error(
        `Stripe product ${li.price.product.id} is missing metadata.printful_sync_variant_id`
      );
    }
    return {
      sync_variant_id: Number(syncVariantId),
      quantity: li.quantity,
    };
  });

  const shipping = fullSession.shipping_details || fullSession.customer_details;
  const address = shipping.address;

  const recipient = {
    name: shipping.name,
    address1: address.line1,
    address2: address.line2 || undefined,
    city: address.city,
    state_code: address.state || undefined,
    country_code: address.country,
    zip: address.postal_code,
    email: fullSession.customer_details.email,
    phone: fullSession.customer_details.phone || undefined,
  };

  const printfulOrder = {
    external_id: crypto.createHash('sha256').update(fullSession.id).digest('hex').slice(0, 24),
    recipient,
    items,
  };

  const url = new URL(`${PRINTFUL_API_BASE}/orders`);
  if (AUTO_CONFIRM) {
    url.searchParams.set('confirm', 'true');
  }

  const headers = {
    Authorization: `Bearer ${PRINTFUL_API_KEY}`,
    'Content-Type': 'application/json',
  };
  if (PRINTFUL_STORE_ID) {
    headers['X-PF-Store-Id'] = PRINTFUL_STORE_ID;
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(printfulOrder),
  });

  const body = await response.json();
  if (!response.ok) {
    throw new Error(`Printful API error ${response.status}: ${JSON.stringify(body)}`);
  }

  console.log(
    `Printful order ${body.result.id} created for Stripe session ${fullSession.id} (${AUTO_CONFIRM ? 'submitted' : 'draft'})`
  );
}

const port = PORT || 3000;
app.listen(port, () => {
  console.log(`Fulfillment service listening on port ${port}`);
});
