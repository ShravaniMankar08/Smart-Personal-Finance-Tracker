import sqlite3 from "sqlite3";
import { open } from "sqlite";
import fs from "fs/promises";

export async function getDb(dbFile = "./finance.db") {
    return open({
        filename: dbFile,
        driver: sqlite3.Database
    });
}

export async function initDb(dbFile = "./finance.db") {

    const db = await getDb(dbFile);

    const sql = await fs.readFile("./schema.sql", "utf8");

    await db.exec(sql);

    await db.close();

    console.log("Database Created Successfully.");
}