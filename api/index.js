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

const app = express();

// ---------------- Middleware ----------------

app.use(express.json());
app.use(cors());

// Images folder
app.use('/images', express.static('images'));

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

    // Already connected
    if (mongoose.connection.readyState === 1) {
        return;
    }

    // Connection already in progress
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

        console.error(
            '❌ MongoDB Connection Error:',
            error.message
        );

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

        console.error(
            '❌ Database connection failed:',
            error.message
        );

        res.status(500).json({

            message: 'MongoDB connection failed',

            error: error.message

        });

    }

});


// ============================================================
// JWT Authentication Middleware
// ============================================================

const authenticateToken = (req, res, next) => {

    const authHeader = req.headers['authorization'];

    const token =
        authHeader && authHeader.split(' ')[1];

    if (!token) {

        return res.status(401).json({

            message: 'Access Token Required'

        });

    }

    jwt.verify(
        token,
        JWT_SECRET,
        (err, user) => {

            if (err) {

                return res.status(403).json({

                    message: 'Invalid or Expired Token'

                });

            }

            req.user = user;

            next();

        }
    );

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

    stock: {
        type: Number,
        default: 10,
        min: 0
    }

});


// ---------------- Order Model ----------------

const orderSchema = new mongoose.Schema({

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

// ---------------- Register ----------------

app.post('/api/auth/register', async (req, res) => {

    try {

        const {
            name,
            email,
            password,
            role
        } = req.body;

        const existingUser = await User.findOne({
            email
        });

        if (existingUser) {

            return res.status(400).json({

                message: 'User already exists'

            });

        }

        const hashedPassword =
            await bcrypt.hash(password, 10);

        const user = new User({

            name,
            email,
            password: hashedPassword,
            role: role || 'customer'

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

        const {
            email,
            password
        } = req.body;

        const user = await User.findOne({
            email
        });

        if (!user) {

            return res.status(400).json({

                message: 'Invalid credentials'

            });

        }

        const isMatch =
            await bcrypt.compare(
                password,
                user.password
            );

        if (!isMatch) {

            return res.status(400).json({

                message: 'Invalid credentials'

            });

        }

        const token =
            jwt.sign(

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
//                       PROFILE ROUTES
// ============================================================

// ---------------- Get Profile ----------------

app.get(
    '/api/users/profile',
    authenticateToken,
    async (req, res) => {

        try {

            const userId =
                req.user.id || req.user._id;

            const user =
                await User.findById(userId)
                    .select('-password');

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

    }
);


// ---------------- Update Profile ----------------

app.put(
    '/api/users/profile',
    authenticateToken,
    async (req, res) => {

        try {

            const userId =
                req.user.id || req.user._id;

            const user =
                await User.findById(userId);

            if (!user) {

                return res.status(404).json({

                    message: 'User not found'

                });

            }

            user.name =
                req.body.name || user.name;

            user.phone =
                req.body.phone !== undefined
                    ? req.body.phone
                    : user.phone;

            user.address =
                req.body.address !== undefined
                    ? req.body.address
                    : user.address;

            if (
                req.body.password &&
                req.body.password.trim() !== ''
            ) {

                user.password =
                    await bcrypt.hash(
                        req.body.password,
                        10
                    );

            }

            const updatedUser =
                await user.save();

            res.json({

                message:
                    'Profile updated successfully',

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

    }
);


// ============================================================
//                       PRODUCT ROUTES
// ============================================================

// ---------------- Get All Products ----------------

app.get('/api/products', async (req, res) => {

    try {

        const products =
            await Product.find();

        res.json(products);

    } catch (err) {

        res.status(500).json({

            message: err.message

        });

    }

});


// ---------------- Add Product ----------------

app.post('/api/products', async (req, res) => {

    try {

        const product =
            new Product(req.body);

        await product.save();

        res.status(201).json(product);

    } catch (err) {

        res.status(500).json({

            message: err.message

        });

    }

});


// ---------------- Update Product ----------------

app.put('/api/products/:id', async (req, res) => {

    try {

        const updatedProduct =
            await Product.findByIdAndUpdate(

                req.params.id,

                req.body,

                {
                    new: true
                }

            );

        res.json(updatedProduct);

    } catch (err) {

        res.status(500).json({

            message: err.message

        });

    }

});


// ---------------- Delete Product ----------------

app.delete('/api/products/:id', async (req, res) => {

    try {

        await Product.findByIdAndDelete(
            req.params.id
        );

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

// ---------------- My Orders ----------------

app.get(
    '/api/orders/my-orders',
    authenticateToken,
    async (req, res) => {

        try {

            const userId = req.user.id || req.user._id;

            const orders = await Order.find({ userId })
                .sort({ createdAt: -1 });

            res.json(orders);

        } catch (err) {

            res.status(500).json({
                message: 'Server error while fetching orders',
                error: err.message
            });

        }

    }
);


// ---------------- Get All Orders ----------------

app.get('/api/orders', async (req, res) => {

    try {

        const orders =
            await Order.find()
                .sort({

                    createdAt: -1

                });

        res.json(orders);

    } catch (err) {

        res.status(500).json({

            message: err.message

        });

    }

});


// ---------------- Create Order ----------------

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
                for (const r of reserved) {
                    await Product.findByIdAndUpdate(r.productId, { $inc: { stock: r.qty } });
                }
                return res.status(400).json({ message: 'Invalid product or quantity in cart.' });
            }

            const updatedProduct = await Product.findOneAndUpdate(
                { _id: productId, stock: { $gte: qty } },
                { $inc: { stock: -qty } },
                { new: true }
            );

            if (!updatedProduct) {
                for (const r of reserved) {
                    await Product.findByIdAndUpdate(r.productId, { $inc: { stock: r.qty } });
                }
                return res.status(409).json({ message: `Insufficient stock for ${item.title || 'selected product'}.` });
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
            (sum, i) => sum + Number(i.price) * Number(i.qty), 0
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
                for (const r of reserved) {
                    await Product.findByIdAndUpdate(r.productId, { $inc: { stock: r.qty } });
                }
                return res.status(400).json({ message: 'Invalid or expired coupon.' });
            }
        }

        await order.save();
        res.status(201).json(order);
    } catch (err) {
        for (const r of reserved) {
            await Product.findByIdAndUpdate(r.productId, { $inc: { stock: r.qty } });
        }
        res.status(500).json({ message: err.message });
    }
});


// ---------------- Update Order Status ----------------

const requireAdmin = (req, res, next) => {
    const role = String(req.user?.role || "").toLowerCase();
    if (role !== "admin") {
        return res.status(403).json({ message: "Admin access required." });
    }
    next();
};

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
        res.status(500).json({ message: err.message });
    }
});


// ---------------- Delete Order ----------------

app.delete('/api/orders/:id', async (req, res) => {

    try {

        await Order.findByIdAndDelete(
            req.params.id
        );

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

// ---------------- Get Product Reviews ----------------

app.get(
    '/api/reviews/product/:id',
    async (req, res) => {

        try {

            const reviews =
                await Review.find({

                    productId:
                        req.params.id

                });

            const count =
                reviews.length;

            const average =
                count > 0
                    ? (

                        reviews.reduce(

                            (acc, item) =>
                                item.rating + acc,

                            0

                        ) / count

                    ).toFixed(1)

                    : 0;

            res.json({

                reviews,

                stats: {

                    average:
                        Number(average),

                    count

                }

            });

        } catch (err) {

            res.status(500).json({

                message:
                    'Error loading reviews'

            });

        }

    }
);


// ---------------- Add Review ----------------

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
//                       CHAT / MESSAGE ROUTES
// ============================================================

// ---------------- Send Message ----------------

app.post(
    '/api/messages/send',
    authenticateToken,
    async (req, res) => {

        try {

            const userId =
                req.user.id || req.user._id;

            const user =
                await User.findById(userId);

            const {
                text
            } = req.body;

            const msg =
                new Message({

                    userId: userId,

                    senderName:
                        user
                            ? user.name
                            : 'Customer',

                    text: text,

                    isAdmin: false

                });

            await msg.save();

            res.status(201).json(msg);

        } catch (err) {

            res.status(500).json({

                message:
                    'Error sending message',

                error:
                    err.message

            });

        }

    }
);


// ---------------- My Messages ----------------

app.get(
    '/api/messages/my-messages',
    authenticateToken,
    async (req, res) => {

        try {

            const userId =
                req.user.id || req.user._id;

            const messages =
                await Message.find({

                    userId: userId

                }).sort({

                    createdAt: 1

                });

            res.json(messages);

        } catch (err) {

            res.status(500).json({

                message:
                    'Error fetching messages'

            });

        }

    }
);


// ---------------- Messages ----------------

app.get(
    '/api/messages',
    authenticateToken,
    async (req, res) => {

        try {

            const userId =
                req.user.id || req.user._id;

            const messages =
                await Message.find({

                    userId: userId

                }).sort({

                    createdAt: 1

                });

            res.json(messages);

        } catch (err) {

            res.status(500).json({

                message:
                    'Error fetching messages'

            });

        }

    }
);


// ---------------- Admin: User List ----------------

app.get(
    '/api/messages/users',
    async (req, res) => {

        try {

            const users =
                await User.find({

                    role: 'customer'

                }).select(

                    'name email _id'

                );

            res.json(users);

        } catch (err) {

            res.status(500).json({

                message: err.message

            });

        }

    }
);


// ---------------- Admin: Specific User Messages ----------------

app.get(
    '/api/messages/user/:userId',
    async (req, res) => {

        try {

            const messages =
                await Message.find({

                    userId:
                        req.params.userId

                }).sort({

                    createdAt: 1

                });

            res.json(messages);

        } catch (err) {

            res.status(500).json({

                message: err.message

            });

        }

    }
);


// ---------------- Admin Reply ----------------

app.post(
    '/api/messages/reply',
    async (req, res) => {

        try {

            const {
                userId,
                text
            } = req.body;

            const msg =
                new Message({

                    userId,

                    senderName: 'Admin',

                    text,

                    isAdmin: true

                });

            await msg.save();

            res.status(201).json(msg);

        } catch (err) {

            res.status(500).json({

                message: err.message

            });

        }

    }
);


// ============================================================
//                     HEALTH CHECK
// ============================================================

app.get('/', (req, res) => {

    res.status(200).json({

        message:
            "Flower Shop Backend is live and working!"

    });

});


// ============================================================
//                     LOCAL SERVER
// ============================================================

const PORT =
    process.env.PORT || 5000;

if (!process.env.VERCEL) {

    connectDB()

        .then(() => {

            app.listen(

                PORT,

                '0.0.0.0',

                () => {

                    console.log(

                        `🚀 Server running on port ${PORT}`

                    );

                }

            );

        })

        .catch((err) => {

            console.error(

                '❌ Failed to start server:',
                err.message

            );

        });

}


// ============================================================
//                     VERCEL EXPORT
// ============================================================

module.exports = app;