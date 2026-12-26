const dns = require('dns');

dns.setServers([
    '8.8.8.8',
    '1.1.1.1'
]);

dns.setDefaultResultOrder('ipv4first');
try {
    require('dotenv').config();
} catch (e) {
    // Vercel deployment Level Ignore
}

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const multer = require('multer');

const app = express();

// ---------------- Middleware ----------------

app.use(express.json({ verify: (req, res, buf) => { req.rawBody = buf; } }));
app.use(cors());

// Images folder
app.use('/images', express.static('images'));

// Multer (Memory storage for Vercel Serverless)
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024 }, // 2MB max
    fileFilter: (req, file, cb) => {
        if (!file.mimetype || !file.mimetype.startsWith('image/')) {
            return cb(new Error('Only image files are allowed'));
        }
        cb(null, true);
    }
});

// ---------------- JWT Secret ----------------

const JWT_SECRET = process.env.JWT_SECRET || 'flora_fleur_secret_key_123';

// ============================================================
//                MONGODB CONNECTION
// ============================================================

const MONGO_URI =
    process.env.MONGO_URI ||
    process.env.MONGODB_URI ||
    'mongodb+srv://saduaadmin:sadia77@cluster0.ykv8qem.mongodb.net/flora_fleur?retryWrites=true&w=majority';

let dbConnectionPromise = null;

async function connectDB() {
    if (mongoose.connection.readyState === 1) {
        return;
    }

    if (!dbConnectionPromise) {
        dbConnectionPromise = mongoose.connect(MONGO_URI, {
            serverSelectionTimeoutMS: 10000,
            connectTimeoutMS: 10000
        });
    }

    try {
        await dbConnectionPromise;
        console.log('✅ MongoDB Connected Successfully!');
    } catch (error) {
        dbConnectionPromise = null;
        console.error('❌ MongoDB Connection Error:', error.message);
        throw error;
    }
}

// ============================================================
//              DATABASE CONNECTION MIDDLEWARE
// ============================================================

app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        console.error('❌ Database connection failed:', error.message);
        res.status(500).json({
            message: 'MongoDB connection failed',
            error: error.message
        });
    }
});

// ============================================================
//         JWT Authentication & Admin Role Middleware
// ============================================================

const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).json({
            message: 'Access Token Required'
        });
    }

    jwt.verify(token, JWT_SECRET, (err, user) => {
        if (err) {
            return res.status(403).json({
                message: 'Invalid or Expired Token'
            });
        }
        req.user = user;
        next();
    });
};

// ✅ Server-side Admin Role Check (Point 1)
const requireAdmin = (req, res, next) => {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({
            message: 'Admin access required'
        });
    }
    next();
};

// ============================================================
//                       MONGODB MODELS
// ============================================================

// ---------------- User Model ----------------

const userSchema = new mongoose.Schema({
    name: {
        type: String,
        required: true
    },
    email: {
        type: String,
        required: true,
        unique: true
    },
    password: {
        type: String,
        required: true
    },
    role: {
        type: String,
        enum: ['customer', 'admin'],
        default: 'customer'
    },
    phone: {
        type: String,
        default: ''
    },
    address: {
        type: String,
        default: ''
    }
});

// ---------------- Product Model ----------------

const productSchema = new mongoose.Schema({
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' },
    title: {
        type: String,
        required: true
    },
    price: {
        type: Number,
        required: true
    },
    category: {
        type: String,
        required: true
    },
    imageUrl: {
        type: String,
        required: true
    },
    description: {
        type: String,
        default: ''
    },
    // ✅ Point 3: Stock Tracking Field
    stock: {
        type: Number,
        default: 10,
        min: 0
    }
});

// ---------------- Order Model ----------------

const orderSchema = new mongoose.Schema({
    discountPercent: Number,
    vendorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Vendor' }],
    payableAmount: Number,
    vendorSplits: [{ vendorId: mongoose.Schema.Types.ObjectId, gross: Number, commission: Number, net: Number }],
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    customerName: String,
    phone: String,
    address: String,
    items: Array,
    totalAmount: Number,
    paymentMethod: String,
    paymentInfo: String,
    status: {
        type: String,
        default: 'Pending'
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// ---------------- Message Model ----------------

const messageSchema = new mongoose.Schema({
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    senderName: String,
    text: String,
    isAdmin: {
        type: Boolean,
        default: false
    },
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// ---------------- Review Model ----------------

const reviewSchema = new mongoose.Schema({
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product'
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
    },
    userName: String,
    rating: {
        type: Number,
        required: true
    },
    comment: String,
    createdAt: {
        type: Date,
        default: Date.now
    }
});

// ---------------- Create Models ----------------

const User = mongoose.model('User', userSchema);
const Product = mongoose.model('Product', productSchema);
const Order = mongoose.model('Order', orderSchema);
const Message = mongoose.model('Message', messageSchema);
const Review = mongoose.model('Review', reviewSchema);

// ============================================================
//                       AUTH ROUTES
// ============================================================

// ---------------- Register (Point 2 Fixed) ----------------

app.post('/api/auth/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({
                message: 'Name, email, and password are required'
            });
        }

        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({
                message: 'User already exists'
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const user = new User({
            name,
            email,
            password: hashedPassword,
            role: 'customer'
        });

        await user.save();

        res.status(201).json({
            message: 'User registered successfully'
        });
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

// ---------------- Login ----------------

app.post('/api/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        const user = await User.findOne({ email });
        if (!user) {
            return res.status(400).json({
                message: 'Invalid credentials'
            });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({
                message: 'Invalid credentials'
            });
        }

        const token = jwt.sign(
            {
                id: user._id,
                role: user.role
            },
            JWT_SECRET,
            {
                expiresIn: '1d'
            }
        );

        res.json({
            token,
            user: {
                id: user._id,
                _id: user._id,
                name: user.name,
                email: user.email,
                phone: user.phone || '',
                address: user.address || '',
                role: user.role
            }
        });
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

// ============================================================
//            ADMIN ROLE MANAGEMENT ROUTE (Point 2)
// ============================================================

app.patch(
    '/api/admin/users/:id/role',
    authenticateToken,
    requireAdmin,
    async (req, res) => {
        try {
            const { role } = req.body;
            if (!['customer', 'admin'].includes(role)) {
                return res.status(400).json({
                    message: 'Invalid role. Must be customer or admin.'
                });
            }

            const updatedUser = await User.findByIdAndUpdate(
                req.params.id,
                { role },
                { new: true, select: '-password' }
            );

            if (!updatedUser) {
                return res.status(404).json({
                    message: 'User not found'
                });
            }

            res.json({
                message: 'User role updated successfully',
                user: updatedUser
            });
        } catch (err) {
            res.status(500).json({
                message: err.message
            });
        }
    }
);

// ============================================================
//                       PROFILE ROUTES
// ============================================================

app.get('/api/users/profile', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId).select('-password');

        if (!user) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.json(user);
    } catch (err) {
        res.status(500).json({
            message: 'Error fetching profile'
        });
    }
});

app.put('/api/users/profile', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        user.name = req.body.name || user.name;
        user.phone = req.body.phone !== undefined ? req.body.phone : user.phone;
        user.address = req.body.address !== undefined ? req.body.address : user.address;

        if (req.body.password && req.body.password.trim() !== '') {
            user.password = await bcrypt.hash(req.body.password, 10);
        }

        const updatedUser = await user.save();

        res.json({
            message: 'Profile updated successfully',
            user: {
                _id: updatedUser._id,
                id: updatedUser._id,
                name: updatedUser.name,
                email: updatedUser.email,
                phone: updatedUser.phone,
                address: updatedUser.address,
                role: updatedUser.role
            }
        });
    } catch (error) {
        res.status(500).json({
            message: 'Error updating profile',
            error: error.message
        });
    }
});

// ============================================================
//                       PRODUCT ROUTES (Point 5)
// ============================================================

app.get('/api/products', async (req, res) => {
    try {
        const { search = '', category = '', page, limit } = req.query;
        const query = {};

        if (String(search).trim()) {
            const safeSearch = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            query.$or = [
                { title: { $regex: safeSearch, $options: 'i' } },
                { description: { $regex: safeSearch, $options: 'i' } }
            ];
        }

        if (category && String(category).toLowerCase() !== 'all') {
            query.category = String(category);
        }

        let mongoQuery = Product.find(query).sort({ _id: -1 });

        if (page || limit) {
            const pageNum = Math.max(parseInt(page, 10) || 1, 1);
            const limitNum = Math.min(Math.max(parseInt(limit, 10) || 8, 1), 50);
            const total = await Product.countDocuments(query);

            res.set('X-Total-Count', String(total));
            res.set('X-Total-Pages', String(Math.ceil(total / limitNum)));

            mongoQuery = mongoQuery.skip((pageNum - 1) * limitNum).limit(limitNum);
        }

        const products = await mongoQuery;
        res.json(products);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

app.post(
    '/api/products/upload',
    authenticateToken,
    requireAdmin,
    (req, res, next) => {
        upload.single('image')(req, res, (err) => {
            if (err) {
                return res.status(400).json({ message: err.message });
            }
            next();
        });
    },
    (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({ message: 'Image file is required' });
            }
            const base64 = req.file.buffer.toString('base64');
            const imageUrl = `data:${req.file.mimetype};base64,${base64}`;
            res.status(201).json({ imageUrl });
        } catch (err) {
            res.status(500).json({ message: err.message });
        }
    }
);

app.post('/api/products', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const stockValue = req.body.stock !== undefined ? Number(req.body.stock) : 10;
        const safeStock = Number.isNaN(stockValue) ? 10 : Math.max(0, stockValue);

        const product = new Product({
            ...req.body,
            stock: safeStock
        });
        await product.save();
        res.status(201).json(product);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

app.put('/api/products/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const updateData = { ...req.body };
        if (updateData.stock !== undefined) {
            const stockValue = Number(updateData.stock);
            if (Number.isNaN(stockValue) || stockValue < 0) {
                return res.status(400).json({
                    message: 'Stock must be a non-negative number.'
                });
            }
            updateData.stock = stockValue;
        }

        const updatedProduct = await Product.findByIdAndUpdate(
            req.params.id,
            updateData,
            { new: true, runValidators: true }
        );
        res.json(updatedProduct);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

app.delete('/api/products/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await Product.findByIdAndDelete(req.params.id);
        res.json({
            message: 'Product deleted'
        });
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

// ============================================================
//                       ORDER ROUTES
// ============================================================

app.get('/api/orders/my-orders', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const orders = await Order.find({ userId }).sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        res.status(500).json({
            message: 'Server error while fetching orders',
            error: err.message
        });
    }
});

app.get('/api/orders', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const orders = await Order.find().sort({ createdAt: -1 });
        res.json(orders);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

// ---------------- Create Order (Atomic Stock Check + Rollback) ----------------

app.post('/api/orders', authenticateToken, async (req, res) => {
    const reserved = [];

    try {
        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId);

        if (!user) {
            return res.status(404).json({ message: 'User not found. Please login again.' });
        }

        const { items, totalAmount, address, phone, paymentMethod, paymentInfo } = req.body;

        if (!Array.isArray(items) || items.length === 0) {
            return res.status(400).json({ message: 'Cart is empty.' });
        }

        if (!address || !phone) {
            return res.status(400).json({ message: 'Address and phone are required.' });
        }

        const verifiedItems = [];

        for (const item of items) {
            const productId = item.productId || item._id || item.id;
            const qty = Number(item.qty ?? item.quantity ?? 1);

            if (!productId || !mongoose.Types.ObjectId.isValid(productId) || !Number.isInteger(qty) || qty <= 0) {
                const err = new Error('Invalid product or quantity in cart.');
                err.statusCode = 400;
                throw err;
            }

            const updatedProduct = await Product.findOneAndUpdate(
                { _id: productId, stock: { $gte: qty } },
                { $inc: { stock: -qty } },
                { new: true }
            );

            if (!updatedProduct) {
                const err = new Error(`Insufficient stock for ${item.title || 'selected product'}.`);
                err.statusCode = 409;
                throw err;
            }

            reserved.push({ productId: updatedProduct._id, qty });

            verifiedItems.push({
                productId: updatedProduct._id,
                title: updatedProduct.title,
                price: updatedProduct.price,
                qty
            });
        }

        const computedTotal = verifiedItems.reduce(
            (sum, i) => sum + Number(i.price) * Number(i.qty),
            0
        );

        const order = new Order({
            userId: user._id,
            customerName: user.name,
            phone,
            address,
            items: verifiedItems,
            totalAmount: Number(totalAmount) || computedTotal,
            paymentMethod: paymentMethod || 'COD',
            paymentInfo: paymentInfo || 'COD'
        });

        if (typeof app.locals.quote === 'function') {
            const priced = await app.locals.quote(order, req.body.couponCode);
            if (req.body.couponCode && !priced) {
                const err = new Error('Invalid or expired coupon.');
                err.statusCode = 400;
                throw err;
            }
        }

        await order.save();
        res.status(201).json(order);
    } catch (err) {
        for (const r of reserved) {
            await Product.findByIdAndUpdate(r.productId, { $inc: { stock: r.qty } });
        }

        const status = err.statusCode || 500;
        res.status(status).json({
            message: err.message
        });
    }
});

// ---------------- Update Order Status (Admin Only + Cancel Stock Restore) ----------------

app.put('/api/orders/:id/status', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const nextStatus = req.body.status;
        const existingOrder = await Order.findById(req.params.id);

        if (!existingOrder) {
            return res.status(404).json({ message: 'Order not found' });
        }

        const wasCancelled = String(existingOrder.status).toLowerCase() === 'cancelled';
        const isCancellingNow = String(nextStatus).toLowerCase() === 'cancelled';

        if (!wasCancelled && isCancellingNow && Array.isArray(existingOrder.items)) {
            for (const item of existingOrder.items) {
                const productId = item.productId || item._id || item.id;
                const qty = Number(item.qty ?? item.quantity ?? 0);
                if (productId && qty > 0) {
                    await Product.findByIdAndUpdate(productId, { $inc: { stock: qty } });
                }
            }
        }

        existingOrder.status = nextStatus;
        await existingOrder.save();

        res.json(existingOrder);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

app.delete('/api/orders/:id', authenticateToken, requireAdmin, async (req, res) => {
    try {
        await Order.findByIdAndDelete(req.params.id);
        res.json({
            message: 'Order deleted'
        });
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

// ============================================================
//                       REVIEW ROUTES
// ============================================================

app.get('/api/reviews/product/:id', async (req, res) => {
    try {
        const reviews = await Review.find({ productId: req.params.id });
        const count = reviews.length;
        const average = count > 0
            ? (reviews.reduce((acc, item) => item.rating + acc, 0) / count).toFixed(1)
            : 0;

        res.json({
            reviews,
            stats: {
                average: Number(average),
                count
            }
        });
    } catch (err) {
        res.status(500).json({
            message: 'Error loading reviews'
        });
    }
});

app.post('/api/reviews', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId);
        const { productId, rating, comment } = req.body;

        if (!productId || !rating || rating < 1 || rating > 5) {
            return res.status(400).json({ message: 'Valid productId and rating (1-5) are required.' });
        }

        const review = new Review({
            productId,
            userId,
            userName: user ? user.name : 'Customer',
            rating: Number(rating),
            comment
        });

        await review.save();
        res.status(201).json({ message: 'Review submitted!', review });
    } catch (err) {
        res.status(500).json({ message: 'Error saving review', error: err.message });
    }
});

// ============================================================
//                       CHAT / MESSAGE ROUTES (SSE)
// ============================================================

const chatClients = new Map(); // userId -> Set(res)
const adminChatClients = new Set(); // Set(res)

function addChatClient(key, res, isAdmin = false) {
    if (isAdmin) {
        adminChatClients.add(res);
        return;
    }
    const id = String(key);
    if (!chatClients.has(id)) chatClients.set(id, new Set());
    chatClients.get(id).add(res);
}

function removeChatClient(key, res, isAdmin = false) {
    if (isAdmin) {
        adminChatClients.delete(res);
        return;
    }
    const id = String(key);
    const set = chatClients.get(id);
    if (set) {
        set.delete(res);
        if (set.size === 0) chatClients.delete(id);
    }
}

function broadcastChatMessage(messageDoc) {
    const payload = `event: message\ndata: ${JSON.stringify(messageDoc)}\n\n`;
    const targetUserId = String(messageDoc.userId);

    const userSet = chatClients.get(targetUserId);
    if (userSet) {
        for (const client of userSet) {
            client.write(payload);
        }
    }
    for (const adminClient of adminChatClients) {
        adminClient.write(payload);
    }
}

app.get('/api/messages/stream', async (req, res) => {
    try {
        const token = req.query.token;
        if (!token) {
            return res.status(401).json({ message: 'Token required for stream' });
        }

        const decoded = jwt.verify(token, JWT_SECRET);
        const userId = String(decoded.id || decoded._id);
        const isAdmin = decoded.role === 'admin';

        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();

        res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

        addChatClient(userId, res, isAdmin);

        const keepAlive = setInterval(() => {
            res.write(': ping\n\n');
        }, 25000);

        req.on('close', () => {
            clearInterval(keepAlive);
            removeChatClient(userId, res, isAdmin);
        });
    } catch (err) {
        return res.status(401).json({ message: 'Invalid or expired token' });
    }
});

app.post('/api/messages/send', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId);
        const { text } = req.body;

        const msg = new Message({
            userId: userId,
            senderName: user ? user.name : 'Customer',
            text: text,
            isAdmin: false
        });

        await msg.save();
        broadcastChatMessage(msg);
        res.status(201).json(msg);
    } catch (err) {
        res.status(500).json({
            message: 'Error sending message',
            error: err.message
        });
    }
});

app.get('/api/messages/my-messages', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const messages = await Message.find({ userId: userId }).sort({ createdAt: 1 });
        res.json(messages);
    } catch (err) {
        res.status(500).json({
            message: 'Error fetching messages'
        });
    }
});

app.get('/api/messages', authenticateToken, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const messages = await Message.find({ userId: userId }).sort({ createdAt: 1 });
        res.json(messages);
    } catch (err) {
        res.status(500).json({
            message: 'Error fetching messages'
        });
    }
});

app.get('/api/messages/users', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const users = await User.find({ role: 'customer' }).select('name email _id');
        res.json(users);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

app.get('/api/messages/user/:userId', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const messages = await Message.find({ userId: req.params.userId }).sort({ createdAt: 1 });
        res.json(messages);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

app.post('/api/messages/reply', authenticateToken, requireAdmin, async (req, res) => {
    try {
        const { userId, text } = req.body;

        const msg = new Message({
            userId,
            senderName: 'Admin',
            text,
            isAdmin: true
        });

        await msg.save();
        broadcastChatMessage(msg);
        res.status(201).json(msg);
    } catch (err) {
        res.status(500).json({
            message: err.message
        });
    }
});

// ============================================================
//                     HEALTH CHECK
// ============================================================

require('../lib/features')(app, { mongoose, User, Product, Order, authenticateToken, JWT_SECRET });

app.get('/', (req, res) => {
    res.status(200).json({
        message: "Flower Shop Backend is live and working!"
    });
});

// ============================================================
//                     LOCAL SERVER
// ============================================================

const PORT = process.env.PORT || 5000;

if (!process.env.VERCEL) {
    connectDB()
        .then(() => {
            app.listen(PORT, '0.0.0.0', () => {
                console.log(`🚀 Server running on port ${PORT}`);
            });
        })
        .catch((err) => {
            console.error('❌ Failed to start server:', err.message);
        });
}

// ============================================================
//                     VERCEL EXPORT
// ============================================================

module.exports = app;
