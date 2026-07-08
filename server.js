import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import fetch from "node-fetch";
import path from "path";
import { fileURLToPath } from "url";

import { getDb, initDb } from "./db.js";

dotenv.config();

const app = express();

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET;
const DB_FILE = process.env.DB_FILE || "./finance.db";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));


// --------------------
// Initialize Database
// --------------------

if (process.argv.includes("--init-db")) {

    await initDb(DB_FILE);

    console.log("Database initialized successfully.");

    process.exit(0);
}


// --------------------
// JWT Middleware
// --------------------

function authMiddleware(req, res, next) {

    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).json({
            error: "No token provided"
        });
    }

    const token = authHeader.startsWith("Bearer ")
        ? authHeader.split(" ")[1]
        : authHeader;

    try {

        const decoded = jwt.verify(token, JWT_SECRET);

        req.user = decoded;

        next();

    } catch {

        return res.status(401).json({
            error: "Invalid Token"
        });

    }

}


// --------------------
// Register
// --------------------

app.post("/api/register", async (req, res) => {

    const { name, email, password } = req.body;

    if (!name || !email || !password) {

        return res.status(400).json({
            error: "All fields are required"
        });

    }

    const db = await getDb(DB_FILE);

    try {

        const existing = await db.get(
            "SELECT * FROM users WHERE email = ?",
            [email]
        );

        if (existing) {

            return res.status(400).json({
                error: "Email already exists"
            });

        }

        const hashedPassword = await bcrypt.hash(password, 10);

        await db.run(
            "INSERT INTO users(name,email,password) VALUES(?,?,?)",
            [name, email, hashedPassword]
        );

        res.json({
            success: true,
            message: "Registration Successful"
        });

    } catch (err) {

        console.log(err);

        res.status(500).json({
            error: "Registration Failed"
        });

    } finally {

        await db.close();

    }

});


// --------------------
// Login
// --------------------

app.post("/api/login", async (req, res) => {

    const { email, password } = req.body;

    const db = await getDb(DB_FILE);

    try {

        const user = await db.get(
            "SELECT * FROM users WHERE email=?",
            [email]
        );

        if (!user) {

            return res.status(400).json({
                error: "Invalid Email or Password"
            });

        }

        const match = await bcrypt.compare(
            password,
            user.password
        );

        if (!match) {

            return res.status(400).json({
                error: "Invalid Email or Password"
            });

        }

        const token = jwt.sign(

            {
                user_id: user.user_id,
                email: user.email,
                name: user.name
            },

            JWT_SECRET,

            {
                expiresIn: "7d"
            }

        );

        res.json({

            token,

            user: {
                name: user.name,
                email: user.email
            }

        });

    } catch (err) {

        console.log(err);

        res.status(500).json({
            error: "Login Failed"
        });

    } finally {

        await db.close();

    }

});
// --------------------
// Add Transaction
// --------------------

app.post("/api/transactions", authMiddleware, async (req, res) => {

    const { amount, type, category, date, notes } = req.body;

    if (!amount || !type || !category || !date) {
        return res.status(400).json({
            error: "Please fill all required fields"
        });
    }

    const db = await getDb(DB_FILE);

    try {

        await db.run(
            `INSERT INTO transactions
            (user_id, amount, type, category, date, notes)
            VALUES (?, ?, ?, ?, ?, ?)`,
            [
                req.user.user_id,
                amount,
                type,
                category,
                date,
                notes || ""
            ]
        );

        res.json({
            success: true,
            message: "Transaction Added"
        });

    } catch (err) {

        console.log(err);

        res.status(500).json({
            error: "Unable to add transaction"
        });

    } finally {

        await db.close();

    }

});


// --------------------
// Get Transactions
// --------------------

app.get("/api/transactions", authMiddleware, async (req, res) => {

    const db = await getDb(DB_FILE);

    try {

        const transactions = await db.all(

            `SELECT *
             FROM transactions
             WHERE user_id=?
             ORDER BY date DESC, transaction_id DESC`,

            [req.user.user_id]

        );

        res.json(transactions);

    } catch (err) {

        console.log(err);

        res.status(500).json({
            error: "Unable to fetch transactions"
        });

    } finally {

        await db.close();

    }

});


// --------------------
// Delete Transaction
// --------------------

app.delete("/api/transactions/:id", authMiddleware, async (req, res) => {

    const db = await getDb(DB_FILE);

    try {

        await db.run(

            `DELETE FROM transactions
             WHERE transaction_id=? AND user_id=?`,

            [
                req.params.id,
                req.user.user_id
            ]

        );

        res.json({
            success: true
        });

    } catch (err) {

        console.log(err);

        res.status(500).json({
            error: "Unable to delete transaction"
        });

    } finally {

        await db.close();

    }

});
// --------------------
// Set Budget
// --------------------

app.post("/api/budgets", authMiddleware, async (req, res) => {

    const { category, limit_amount, month, year } = req.body;

    const db = await getDb(DB_FILE);

    try {

        await db.run(
            `INSERT INTO budgets(user_id,category,limit_amount,month,year)
             VALUES(?,?,?,?,?)`,
            [
                req.user.user_id,
                category,
                limit_amount,
                month,
                year
            ]
        );

        res.json({ success: true });

    } finally {

        await db.close();

    }

});


// --------------------
// Get Budgets
// --------------------

app.get("/api/budgets", authMiddleware, async (req, res) => {

    const db = await getDb(DB_FILE);

    try {

        const budgets = await db.all(

            "SELECT * FROM budgets WHERE user_id=?",

            [req.user.user_id]

        );

        res.json(budgets);

    } finally {

        await db.close();

    }

});
app.get("/api/summary", authMiddleware, async (req, res) => {

    const db = await getDb(DB_FILE);

    try {

        const totals = await db.get(

            `SELECT
            SUM(CASE WHEN type='income' THEN amount ELSE 0 END) total_income,
            SUM(CASE WHEN type='expense' THEN amount ELSE 0 END) total_expense
            FROM transactions
            WHERE user_id=?`,

            [req.user.user_id]

        );

        const categories = await db.all(

            `SELECT
            category,
            SUM(amount) spent
            FROM transactions
            WHERE user_id=?
            AND type='expense'
            GROUP BY category`,

            [req.user.user_id]

        );

        res.json({

            total_income: totals.total_income || 0,

            total_expense: totals.total_expense || 0,

            balance:
                (totals.total_income || 0) -
                (totals.total_expense || 0),

            expenses_by_category: categories

        });

    } finally {

        await db.close();

    }

});
app.listen(PORT, () => {

    console.log(`Server running on http://localhost:${PORT}`);

});