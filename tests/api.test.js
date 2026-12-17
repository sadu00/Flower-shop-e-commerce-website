const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
jest.mock('stripe', () => {
  const Real = jest.requireActual('stripe');
  return key => Object.assign(Real(key), { checkout: { sessions: { create: async () => ({ url: 'https://stripe.test/pay' }) } } });
});
let db, app, token, order;
const as = r => r.set('Authorization', `Bearer ${token}`);

beforeAll(async () => {
  db = await MongoMemoryServer.create();
  Object.assign(process.env, { MONGO_URI: db.getUri(), VERCEL: '1', STRIPE_SECRET_KEY: 'sk_test_dummy', STRIPE_WEBHOOK_SECRET: 'whsec_test' });
  app = require('../api/index');
  const u = { name: 'T', email: 't@x.com', password: 'secret1' };
  await request(app).post('/api/auth/register').send(u);
  token = (await request(app).post('/api/auth/login').send(u)).body.token;
}, 120000);
afterAll(async () => { await mongoose.disconnect(); await db.stop(); });

test('creates an order', async () => {
  const r = await as(request(app).post('/api/orders')).send({ items: [{ title: 'Rose', price: 100 }], address: 'Sylhet', phone: '017' });
  expect(r.status).toBe(201); order = r.body;
});
test('forgot-password does not reveal unknown emails', async () => {
  const r = await request(app).post('/api/auth/forgot-password').send({ email: 'no@x.com' });
  expect(r.status).toBe(200);
});
test('reset-password rejects a bad token', async () => {
  const r = await request(app).post('/api/auth/reset-password').send({ token: 'bad', password: 'secret2' });
  expect(r.status).toBe(400);
});
test('customer cannot create coupon', async () => {
  expect((await as(request(app).post('/api/coupons')).send({})).status).toBe(403);
});
test('webhook rejects a bad signature', async () => {
  expect((await request(app).post('/api/payments/webhook').set('stripe-signature', 'x').send({})).status).toBe(400);
});
test('signed webhook marks order Paid', async () => {
  const Order = mongoose.model('Order');
  await Order.findByIdAndUpdate(order._id, { payableAmount: 100 });
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { payment_status: 'paid', amount_total: 10000, metadata: { orderId: order._id } } } });
  const sig = require('stripe')('sk_test_dummy').webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
  await request(app).post('/api/payments/webhook').set('stripe-signature', sig).set('Content-Type', 'application/json').send(payload);
  expect((await Order.findById(order._id)).status).toBe('Paid');
});

test('vendor, coupon, payment session, dashboard, wishlist', async () => {
  const m = n => mongoose.model(n);
  const user = await m('User').findOne({ email: 't@x.com' });
  const vendor = await m('Vendor').create({ name: 'V', userId: user._id, commissionRate: 10 });
  const p = await m('Product').create({ title: 'Lily', price: 200, category: 'c', imageUrl: 'i', vendorId: vendor._id });
  await m('Coupon').create({ code: 'SAVE10', percent: 10, expiresAt: new Date(Date.now() + 60000) });
  const o = await as(request(app).post('/api/orders')).send({ items: [{ _id: p.id, qty: 1 }], address: 'a', phone: '1', couponCode: 'save10' });
  expect(o.body.totalAmount).toBe(180);
  const s = await as(request(app).post(`/api/orders/${o.body._id}/payment-session`));
  expect(s.body.url).toBe('https://stripe.test/pay');
  await m('Order').findByIdAndUpdate(o.body._id, { status: 'Paid' });
  expect((await as(request(app).get('/api/vendors/me/dashboard'))).body.net).toBe(162);
  expect((await as(request(app).post(`/api/wishlist/${p.id}`))).body.products).toHaveLength(1);
});
test('reset link works only once', async () => {
  const u = await mongoose.model('User').findOne({ email: 't@x.com' });
  const t = require('jsonwebtoken').sign({ id: u.id }, 'flora_fleur_secret_key_123' + u.password);
  const send = () => request(app).post('/api/auth/reset-password').send({ token: t, password: 'newpass1' });
  delete process.env.JWT_SECRET;
  expect((await send()).status).toBe(200);
  expect((await send()).status).toBe(400);
});
