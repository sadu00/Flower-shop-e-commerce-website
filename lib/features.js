const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

module.exports = (app, { mongoose, User, Product, Order, authenticateToken: auth, JWT_SECRET }) => {
  const Id = mongoose.Schema.Types.ObjectId;
  const Coupon = mongoose.model('Coupon', new mongoose.Schema({
    code: { type: String, required: true, unique: true, uppercase: true },
    percent: { type: Number, required: true, min: 1, max: 90 },
    expiresAt: { type: Date, required: true }
  }));
  const Wishlist = mongoose.model('Wishlist', new mongoose.Schema({
    userId: { type: Id, unique: true }, products: [{ type: Id, ref: 'Product' }]
  }));
  const Vendor = mongoose.model('Vendor', new mongoose.Schema({
    name: { type: String, required: true }, userId: { type: Id, required: true },
    commissionRate: { type: Number, default: 10, min: 0, max: 100 }
  }));

  const fail = (res, code, message) => res.status(code).json({ message });
  const admin = (req, res, next) => req.user.role === 'admin' ? next() : fail(res, 403, 'Admin only');
  const stripe = () => require('stripe')(process.env.STRIPE_SECRET_KEY);
  const ownOrder = (req) => mongoose.isValidObjectId(req.params.id)
    ? Order.findOne({ _id: req.params.id, userId: req.user.id }) : null;

  // Price always comes from the database, never from the client
  async function priced(order) {
    const lines = [];
    for (const i of order.items) {
      const id = i.productId || i._id || i.id;
      const p = mongoose.isValidObjectId(id) ? await Product.findById(id) : await Product.findOne({ title: i.title || i.name });
      const qty = Number(i.qty || i.quantity || 1);
      if (!p || !Number.isInteger(qty) || qty < 1) return null;
      lines.push({ vendorId: p.vendorId, amount: p.price * qty });
    }
    return lines;
  }

  // Server-side price, discount and vendor split
  async function quote(order, code) {
    if (code) {
      const c = await Coupon.findOne({ code: String(code).toUpperCase(), expiresAt: { $gt: new Date() } });
      if (!c) return false;
      order.discountPercent = c.percent;
    }
    const lines = await priced(order);
    if (!lines) return false;
    const factor = 1 - (order.discountPercent || 0) / 100;
    order.payableAmount = Math.round(lines.reduce((s, l) => s + l.amount, 0) * factor);
    const split = {};
    for (const l of lines) if (l.vendorId) split[l.vendorId] = (split[l.vendorId] || 0) + l.amount * factor;
    order.vendorIds = Object.keys(split);
    order.vendorSplits = await Promise.all(Object.entries(split).map(async ([vendorId, gross]) => {
      const rate = (await Vendor.findById(vendorId))?.commissionRate ?? 10;
      const commission = Math.round(gross * rate) / 100;
      return { vendorId, gross, commission, net: gross - commission };
    }));
    if (order.discountPercent) order.totalAmount = order.payableAmount;
    return true;
  }
  app.locals.quote = quote;

  // ---- 1. Payment (Stripe test mode) ----
  app.post('/api/orders/:id/payment-session', auth, async (req, res) => {
    const order = await ownOrder(req);
    if (!order) return fail(res, 404, 'Order not found');
    if (order.status !== 'Pending') return fail(res, 400, 'Order is not payable');
    if (!await quote(order)) return fail(res, 400, 'Invalid order items');
    const site = process.env.FRONTEND_URL || 'http://localhost:5000';
    const session = await stripe().checkout.sessions.create({
      mode: 'payment',
      line_items: [{ quantity: 1, price_data: { currency: 'bdt', unit_amount: order.payableAmount * 100, product_data: { name: 'Bloomly order' } } }],
      metadata: { orderId: String(order._id) },
      success_url: `${site}/orders.html`, cancel_url: `${site}/cart.html`
    });
    await order.save();
    res.json({ url: session.url });
  });

  app.post('/api/payments/webhook', async (req, res) => {
    let event;
    try {
      event = stripe().webhooks.constructEvent(req.rawBody, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
    } catch { return fail(res, 400, 'Invalid signature'); }
    const s = event.data.object;
    if (event.type === 'checkout.session.completed' && s.payment_status === 'paid') {
      const order = await Order.findById(s.metadata.orderId);
      if (order && s.amount_total === order.payableAmount * 100) {
        order.status = 'Paid';
        await order.save();
      }
    }
    res.json({ received: true });
  });

  // ---- 2. Password reset ----
  // Secret includes the old hash, so a link works only once
  app.post('/api/auth/forgot-password', async (req, res) => {
    const user = await User.findOne({ email: String(req.body.email || '') });
    if (user) {
      const token = jwt.sign({ id: user._id }, JWT_SECRET + user.password, { expiresIn: '15m' });
      const link = `${process.env.FRONTEND_URL || 'http://localhost:5000'}/reset-password.html#${token}`;
      await require('nodemailer').createTransport(process.env.SMTP_URL || { jsonTransport: true })
        .sendMail({ from: process.env.MAIL_FROM || 'no-reply@bloomly.test', to: user.email, subject: 'Reset your Bloomly password', text: link });
    }
    res.json({ message: 'If the email exists, a reset link has been sent.' });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    const { token, password } = req.body;
    const id = jwt.decode(token || '')?.id;
    const user = mongoose.isValidObjectId(id) ? await User.findById(id) : null;
    try { jwt.verify(token, JWT_SECRET + user.password); } catch { return fail(res, 400, 'Invalid or expired link'); }
    if (!password || password.length < 6) return fail(res, 400, 'Password needs 6+ characters');
    user.password = await bcrypt.hash(password, 10);
    await user.save();
    res.json({ message: 'Password updated' });
  });

  // ---- 4. Coupon + Wishlist ----
  app.post('/api/coupons', auth, admin, async (req, res) => res.status(201).json(await Coupon.create(req.body)));
  app.post('/api/orders/:id/apply-coupon', auth, async (req, res) => {
    const order = await ownOrder(req);
    const c = await Coupon.findOne({ code: String(req.body.code || '').toUpperCase(), expiresAt: { $gt: new Date() } });
    if (!order || order.status !== 'Pending' || !c) return fail(res, 400, 'Invalid order or coupon');
    await quote(order, c.code);
    await order.save();
    res.json({ discountPercent: c.percent });
  });
  const wish = (req, update) => Wishlist.findOneAndUpdate({ userId: req.user.id }, update, { upsert: true, returnDocument: 'after' }).populate('products');
  app.get('/api/wishlist', auth, async (req, res) => res.json(await wish(req, {})));
  app.post('/api/wishlist/:productId', auth, async (req, res) => res.json(await wish(req, { $addToSet: { products: req.params.productId } })));
  app.delete('/api/wishlist/:productId', auth, async (req, res) => res.json(await wish(req, { $pull: { products: req.params.productId } })));

  // ---- 5. Multi-vendor ----
  app.post('/api/vendors', auth, admin, async (req, res) => res.status(201).json(await Vendor.create(req.body)));
  app.put('/api/vendors/:id/products/:productId', auth, admin, async (req, res) =>
    res.json(await Product.findByIdAndUpdate(req.params.productId, { vendorId: req.params.id }, { returnDocument: 'after' })));
  app.get('/api/vendors/me/dashboard', auth, async (req, res) => {
    const vendor = await Vendor.findOne({ userId: req.user.id });
    if (!vendor) return fail(res, 404, 'Not a vendor');
    const orders = await Order.find({ 'vendorSplits.vendorId': vendor._id, status: { $ne: 'Pending' } });
    const mine = orders.map(o => o.vendorSplits.find(v => String(v.vendorId) === String(vendor._id)));
    const sum = k => mine.reduce((s, v) => s + v[k], 0);
    res.json({ vendor: vendor.name, products: await Product.countDocuments({ vendorId: vendor._id }),
      orders: orders.length, gross: sum('gross'), commission: sum('commission'), net: sum('net') });
  });
};
