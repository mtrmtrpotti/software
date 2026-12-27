
import "dotenv/config";
import express from "express";
import cors from "cors";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { prisma } from "./db.js";
import { requireAuth, signToken } from "./auth.js";

const app = express();

const port = Number(process.env.PORT || 5000);

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is missing.");
}

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be at least 32 characters.");
}

// CORS
const allowedOrigins = [
  "https://software-beta-dun.vercel.app",
  "http://localhost:5173",
];

const clientUrl = process.env.CLIENT_URL?.replace(/\/+$/, "");

if (clientUrl && !allowedOrigins.includes(clientUrl)) {
  allowedOrigins.push(clientUrl);
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      console.error("Blocked CORS origin:", origin);
      return callback(new Error("CORS origin not allowed"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
    optionsSuccessStatus: 204,
  })
);

app.use(express.json({ limit: "20kb" }));

// Helpers
const asyncRoute = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const shopFor = (userId) =>
  prisma.shop.findUnique({
    where: { ownerId: userId },
  });

const dateOnly = () => {
  const d = new Date();

  return new Date(
    Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
  );
};

// Health
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "SCAN IT API",
  });
});

// Register
app.post(
  "/api/auth/register",
  asyncRoute(async (req, res) => {
    const { name, shopName, email, password } = req.body;

    if (
      !name?.trim() ||
      !shopName?.trim() ||
      !email?.trim() ||
      typeof password !== "string" ||
      password.length < 8
    ) {
      return res.status(400).json({
        message:
          "Enter your name, shop name, valid email and a password of at least 8 characters.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const exists = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (exists) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: {
        name: name.trim(),
        email: normalizedEmail,
        passwordHash,
        shop: {
          create: {
            shopName: shopName.trim(),
            qrToken: randomBytes(24).toString("hex"),
          },
        },
      },
      include: {
        shop: true,
      },
    });

    res.status(201).json({
      token: signToken(user.id),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  })
);

// Login
app.post(
  "/api/auth/login",
  asyncRoute(async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        message: "Email and password are required.",
      });
    }

    const user = await prisma.user.findUnique({
      where: {
        email: String(email).trim().toLowerCase(),
      },
    });

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        message: "Incorrect email or password.",
      });
    }

    res.json({
      token: signToken(user.id),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
    });
  })
);

// Current user
app.get(
  "/api/auth/me",
  requireAuth,
  asyncRoute(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      include: { shop: true },
    });

    if (!user) {
      return res.status(404).json({
        message: "Account not found.",
      });
    }

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
      shop: user.shop
        ? { shopName: user.shop.shopName }
        : null,
    });
  })
);

// Shop and QR
app.get(
  "/api/shops/me",
  requireAuth,
  asyncRoute(async (req, res) => {
    const shop = await shopFor(req.userId);

    if (!shop) {
      return res.status(404).json({
        message: "Shop not found.",
      });
    }

    const base =
      clientUrl || "http://localhost:5173";

    res.json({
      shop: {
        id: shop.id,
        shopName: shop.shopName,
        qrToken: shop.qrToken,
        qrUrl: `${base}/checkin/${shop.qrToken}`,
      },
    });
  })
);

// Dashboard
app.get(
  "/api/dashboard",
  requireAuth,
  asyncRoute(async (req, res) => {
    const shop = await shopFor(req.userId);

    if (!shop) {
      return res.status(404).json({
        message: "Shop not found.",
      });
    }

    const now = new Date();

    const startToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );

    const startWeek = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() - 6
    );

    const [sales, customerCount, visitCount] =
      await Promise.all([
        prisma.sale.findMany({
          where: {
            shopId: shop.id,
            status: "completed",
          },
          orderBy: { createdAt: "desc" },
        }),

        prisma.customer.count({
          where: { shopId: shop.id },
        }),

        prisma.visit.count({
          where: { shopId: shop.id },
        }),
      ]);

    const totalSales = sales.reduce(
      (sum, s) => sum + Number(s.amount),
      0
    );

    const todaySales = sales
      .filter((s) => s.createdAt >= startToday)
      .reduce((sum, s) => sum + Number(s.amount), 0);

    const weeklySales = Array.from({ length: 7 }, (_, i) => {
      const day = new Date(startWeek);
      day.setDate(startWeek.getDate() + i);

      const next = new Date(day);
      next.setDate(day.getDate() + 1);

      return {
        day: day.toLocaleDateString("en-IN", {
          weekday: "short",
        }),
        amount: sales
          .filter(
            (s) => s.createdAt >= day && s.createdAt < next
          )
          .reduce((sum, s) => sum + Number(s.amount), 0),
      };
    });

    res.json({
      todaySales,
      totalSales,
      salesCount: sales.length,
      customerCount,
      visitCount,
      weeklySales,
    });
  })
);

// Get sales
app.get(
  "/api/sales",
  requireAuth,
  asyncRoute(async (req, res) => {
    const shop = await shopFor(req.userId);

    if (!shop) {
      return res.status(404).json({
        message: "Shop not found.",
      });
    }

    const sales = await prisma.sale.findMany({
      where: { shopId: shop.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    res.json({
      sales: sales.map((s) => ({
        id: s.id,
        amount: Number(s.amount),
        status: s.status,
        createdAt: s.createdAt,
      })),
    });
  })
);

// Add sale
app.post(
  "/api/sales",
  requireAuth,
  asyncRoute(async (req, res) => {
    const amount = Number(req.body.amount);

    if (
      !Number.isFinite(amount) ||
      amount <= 0 ||
      amount > 100000000
    ) {
      return res.status(400).json({
        message: "Enter a valid sale amount.",
      });
    }

    const shop = await shopFor(req.userId);

    if (!shop) {
      return res.status(404).json({
        message: "Shop not found.",
      });
    }

    const sale = await prisma.sale.create({
      data: {
        shopId: shop.id,
        amount,
        status: "completed",
      },
    });

    res.status(201).json({
      sale: {
        id: sale.id,
        amount: Number(sale.amount),
        status: sale.status,
        createdAt: sale.createdAt,
      },
    });
  })
);

// Customers
app.get(
  "/api/customers",
  requireAuth,
  asyncRoute(async (req, res) => {
    const shop = await shopFor(req.userId);

    if (!shop) {
      return res.status(404).json({
        message: "Shop not found.",
      });
    }

    const customers = await prisma.customer.findMany({
      where: { shopId: shop.id },
      include: {
        visits: {
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({
      customers: customers.map((c) => ({
        id: c.id,
        phone: c.phone,
        visitCount: c.visits.length,
        stars: c.visits.filter((v) => v.starAwarded).length,
        lastVisit: c.visits[0]?.createdAt || null,
      })),
    });
  })
);

// Customer QR check-in
app.post(
  "/api/public/checkin/:token",
  asyncRoute(async (req, res) => {
    const {
      phone,
      loyaltyConsent,
      marketingConsent,
    } = req.body;

    const normalizedPhone = String(phone || "").replace(/\D/g, "");

    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      return res.status(400).json({
        message: "Enter a valid 10-digit Indian mobile number.",
      });
    }

    if (loyaltyConsent !== true) {
      return res.status(400).json({
        message: "Loyalty consent is required to check in.",
      });
    }

    const shop = await prisma.shop.findUnique({
      where: { qrToken: req.params.token },
    });

    if (!shop) {
      return res.status(404).json({
        message: "This shop QR code is not valid.",
      });
    }

    const customer = await prisma.customer.upsert({
      where: {
        shopId_phone: {
          shopId: shop.id,
          phone: normalizedPhone,
        },
      },
      create: {
        shopId: shop.id,
        phone: normalizedPhone,
        loyaltyConsent: true,
        marketingConsent: marketingConsent === true,
        consentAt: new Date(),
      },
      update: {
        loyaltyConsent: true,
        marketingConsent: marketingConsent === true,
        consentAt: new Date(),
        optedOut: false,
      },
    });

    const today = dateOnly();

    try {
      await prisma.visit.create({
        data: {
          shopId: shop.id,
          customerId: customer.id,
          visitDate: today,
          starAwarded: true,
        },
      });

      const totalStars = await prisma.visit.count({
        where: {
          shopId: shop.id,
          customerId: customer.id,
          starAwarded: true,
        },
      });

      return res.status(201).json({
        starAwarded: true,
        totalStars,
        shopName: shop.shopName,
      });
    } catch (error) {
      if (error.code !== "P2002") {
        throw error;
      }

      const totalStars = await prisma.visit.count({
        where: {
          shopId: shop.id,
          customerId: customer.id,
          starAwarded: true,
        },
      });

      return res.json({
        starAwarded: false,
        totalStars,
        shopName: shop.shopName,
      });
    }
  })
);

// Error handler
app.use((err, _req, res, _next) => {
  console.error("API Error:", err);

  res.status(500).json({
    message: "Server error. Please try again.",
  });
});

// Vercel export
export default app;

// Local development only
if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => {
    console.log(`SCAN IT API listening on ${port}`);
  });
}
