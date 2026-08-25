# imperfectpaws fulfillment

Stripe Checkout → Printful order automation for imperfectpaws.com.

## How it works

1. Customer pays through Stripe Checkout on the site (hosted wherever the storefront lives, e.g. Hostinger).
2. Stripe sends a `checkout.session.completed` webhook to this service.
3. This service maps each purchased line item to a Printful variant and creates the order via the Printful API.

This service runs independently of Hostinger — Hostinger keeps hosting the storefront, this just needs its own always-on HTTPS endpoint for Stripe to call.

## One-time setup

### 1. Tag your Stripe products with Printful variant IDs

In the Stripe Dashboard, for each **Product** (not price) you sell, add metadata:

```
printful_variant_id = <the numeric Printful variant id>
```

Find variant IDs in Printful under your product → variant details, or via `GET https://api.printful.com/products/variant/{id}` while browsing the catalog.

### 2. Get a Printful API key

Printful dashboard → Settings → Stores → your store → API → generate a Private token.

### 3. Deploy this service (Render, free tier is enough to start)

- Push this folder to a GitHub repo.
- On [render.com](https://render.com): New → Web Service → connect the repo.
- Build command: `npm install`
- Start command: `npm start`
- Add environment variables (see `.env.example`): `STRIPE_SECRET_KEY`, `PRINTFUL_API_KEY`, `PRINTFUL_STORE_ID` (if applicable).
- Deploy. Note the resulting URL, e.g. `https://imperfectpaws-fulfillment.onrender.com`.

### 4. Create the Stripe webhook

Stripe Dashboard → Developers → Webhooks → Add endpoint:

- URL: `https://<your-render-url>/webhook/stripe`
- Event: `checkout.session.completed`

Copy the generated signing secret into `STRIPE_WEBHOOK_SECRET` on Render, then redeploy.

### 5. Test with draft orders first

Leave `PRINTFUL_AUTO_CONFIRM=false`. Run a real (or Stripe test-mode) checkout, confirm the resulting order shows up correctly as a **draft** in Printful (correct product, variant, address). Once confirmed, set `PRINTFUL_AUTO_CONFIRM=true` and redeploy so orders submit for fulfillment automatically.

## Local development

```bash
cp .env.example .env   # fill in real values
npm install
npm start
```

Use the [Stripe CLI](https://stripe.com/docs/stripe-cli) to forward webhooks to `localhost:3000/webhook/stripe` while testing locally.
