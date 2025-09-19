// server.js
import express from "express";
import cors from "cors";
import { readFile, writeFile, mkdir } from "fs/promises";
import { existsSync } from "fs";
import path from "path";

const app = express();
app.use(cors());
app.use(express.json());

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "recipes.json");

// Ensure data dir & file exist
async function ensureDataFile() {
  if (!existsSync(DATA_DIR)) {
    await mkdir(DATA_DIR, { recursive: true });
  }
  if (!existsSync(DATA_FILE)) {
    await writeFile(DATA_FILE, "[]", "utf8");
  }
}

// Read recipes
async function readRecipes() {
  await ensureDataFile();
  const raw = await readFile(DATA_FILE, "utf8");
  return JSON.parse(raw || "[]");
}

// Write recipes (simple atomic write)
async function writeRecipes(recipes) {
  await writeFile(DATA_FILE, JSON.stringify(recipes, null, 2), "utf8");
}

// Basic ID generator
function makeId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2,7);
}

/* ---------- Routes ---------- */

// GET all recipes
app.get("/api/recipes", async (req, res, next) => {
  try {
    const recipes = await readRecipes();
    res.json(recipes);
  } catch (err) {
    next(err);
  }
});

// GET single recipe
app.get("/api/recipes/:id", async (req, res, next) => {
  try {
    const recipes = await readRecipes();
    const found = recipes.find(r => r.id === req.params.id);
    if (!found) return res.status(404).json({ error: "Recipe not found" });
    res.json(found);
  } catch (err) {
    next(err);
  }
});

// POST add recipe
app.post("/api/recipes", async (req, res, next) => {
  try {
    const { title, ingredients, instructions, author } = req.body;
    // simple validation:
    if (!title || !Array.isArray(ingredients) || !instructions) {
      return res.status(400).json({ error: "title, ingredients (array) and instructions are required" });
    }

    const recipes = await readRecipes();
    const newRecipe = {
      id: makeId(),
      title: String(title),
      author: author ? String(author) : "Anonymous",
      ingredients,
      instructions: String(instructions),
      createdAt: new Date().toISOString()
    };

    recipes.push(newRecipe);
    await writeRecipes(recipes);

    // broadcast to SSE clients (if any)
    if (sseClients.size) {
      const payload = `data: ${JSON.stringify({ event: "new_recipe", recipe: newRecipe })}\n\n`;
      for (const resClient of sseClients) {
        resClient.write(payload);
      }
    }

    res.status(201).json(newRecipe);
  } catch (err) {
    next(err);
  }
});

/* ---------- Optional: simple Server-Sent Events for real-time updates ---------- */
const sseClients = new Set();

app.get("/api/recipes/stream", (req, res) => {
  // SSE headers
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders?.();

  // Keep client in set
  sseClients.add(res);

  // Send heartbeat every 20s to keep connection alive
  const interval = setInterval(() => {
    res.write(`:\n`); // comment line as heartbeat
  }, 20000);

  req.on("close", () => {
    clearInterval(interval);
    sseClients.delete(res);
  });
});

/* ---------- 404 & error handlers ---------- */
app.use((req, res) => {
  res.status(404).json({ error: "Not Found" });
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Server error", message: err?.message });
});

/* ---------- Start server ---------- */
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Recipe API listening on port ${PORT}`);
});

