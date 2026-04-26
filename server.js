import express from "express";
import mongoose from "mongoose";
import cors from "cors";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import path from "path";
import { fileURLToPath } from "url";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// Fix __dirname
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Serve frontend
app.use(express.static(path.join(__dirname, "public")));

// ================= IMPORTANT FIX =================
// Prevent mongoose buffering timeout error
mongoose.set("bufferCommands", false);

// ================= GEMINI =================
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY
});

// ================= MODELS =================

const Journal = mongoose.model("Journal", {
  userEmail: String,
  text: String,
  mood: String,
  reason: String,
  suggestions: [String],
  date: { type: Date, default: Date.now }
});

const User = mongoose.model("User", {
  name: String,
  username: String,
  email: String,
  password: String,
  mood: String,
  q1: String,
  q2: String
});

// ================= DECISION ENGINE =================
const decideAction = (mood) => {
  if (mood === "stressed") return ["Breathing exercise", "Reduce workload"];
  if (mood === "happy") return ["Set bigger goals", "Stay consistent"];
  if (mood === "anxious") return ["Take a walk", "Talk to a friend"];
  if (mood === "productive") return ["Increase challenge", "Add new goals"];
  return ["Stay balanced", "Reflect calmly"];
};

// ================= ROUTES =================

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "login.html"));
});

// ================= AUTH =================

// Signup
app.post("/signup", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ message: "Email required" });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.json({ message: "User already exists" });
    }

    await User.create(req.body);

    res.json({ message: "Signup successful" });

  } catch (err) {
    console.log("Signup Error:", err);
    res.status(500).json({ message: "Error in signup" });
  }
});

// Login
app.post("/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email, password });

    if (!user) {
      return res.json({ message: "Invalid credentials" });
    }

    res.json({
      message: "Login success",
      user: {
        email: user.email,
        name: user.name,
        mood: user.mood
      }
    });

  } catch (err) {
    console.log("Login Error:", err);
    res.status(500).json({ message: "Error in login" });
  }
});

// ================= JOURNAL =================

app.post("/journal", async (req, res) => {
  try {
    const { text, email } = req.body;

    if (!text || !email) {
      return res.status(400).json({ error: "Missing text or email" });
    }

    // Mood detection
    let moodData = { mood: "confused", reason: "AI failed" };

    try {
      const moodResponse = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Analyze this journal entry.

Return ONLY JSON:
{
  "mood": "happy/stressed/anxious/productive/confused",
  "reason": "short reason"
}

Text: ${text}`
      });

      const clean = moodResponse.text.replace(/```json|```/g, "").trim();
      moodData = JSON.parse(clean);

    } catch (err) {
      console.log("Mood AI Error:", err.message);
    }

    const actions = decideAction(moodData.mood);

    let sugData = {
      suggestions: ["Take rest", "Stay calm", "Reflect"],
      motivation: "Keep going 💪"
    };

    try {
      const suggestionResponse = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `User mood: ${moodData.mood}
Actions: ${actions.join(", ")}

Return ONLY JSON:
{
  "suggestions": ["", "", ""],
  "motivation": ""
}`
      });

      const clean = suggestionResponse.text.replace(/```json|```/g, "").trim();
      sugData = JSON.parse(clean);

    } catch (err) {
      console.log("Suggestion AI Error:", err.message);
    }

    await Journal.create({
      userEmail: email,
      text,
      mood: moodData.mood,
      reason: moodData.reason,
      suggestions: sugData.suggestions
    });

    res.json({
      mood: moodData.mood,
      reason: moodData.reason,
      suggestions: sugData.suggestions,
      motivation: sugData.motivation
    });

  } catch (err) {
    console.log("Final Error:", err);
    res.status(500).json({ error: "Something went wrong" });
  }
});

// ================= START SERVER ONLY AFTER DB =================

const startServer = async () => {
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });

    console.log("MongoDB Connected");

    const PORT = process.env.PORT || 5000;

    app.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });

  } catch (err) {
    console.error("MongoDB Connection Error:", err);
  }
};

startServer();