/**
 * Vercel Serverless Function: /api/career-ai
 * Supports BOTH:
 *  1) mode: 'chat' -> Natural chatbot replies for the Career Detail side chat
 *  2) default      -> Generates 5 career roadmaps in { careers: [...] } JSON
 *
 * Requires GEMINI_API_KEY set in your Vercel Environment Variables.
 */

const GEMINI_MODEL = "gemini-3.5-flash-lite";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed. Use POST." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "GEMINI_API_KEY is missing in Vercel environment variables." });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`;

    // =========================================================
    // MODE 1: SIDE AI CHATBOX (mode === 'chat')
    // =========================================================
    if (body.mode === "chat") {
      const userMessage = String(body.message || "").trim();
      const systemPrompt = String(
        body.systemPrompt ||
        "You are a friendly, concise Indian career counselor chatbot inside GuideMe."
      );

      if (!userMessage) {
        return res.status(400).json({ error: "Missing chat message." });
      }

      // Build multi-turn conversation history for Gemini
      const history = Array.isArray(body.history) ? body.history : [];
      const contents = history
        .filter((m) => m && m.text && (m.role === "user" || m.role === "model"))
        .map((m) => ({
          role: m.role,
          parts: [{ text: String(m.text) }]
        }));

      // Ensure the latest user message is always included
      const lastTurn = contents[contents.length - 1];
      if (!lastTurn || lastTurn.role !== "user" || lastTurn.parts[0].text !== userMessage) {
        contents.push({ role: "user", parts: [{ text: userMessage }] });
      }

      const geminiRes = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }]
          },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 350
          }
        })
      });

      const geminiData = await geminiRes.json();
      if (!geminiRes.ok) {
        return res.status(geminiRes.status).json({
          error: geminiData?.error?.message || "Gemini API chat request failed."
        });
      }

      const reply =
        geminiData?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ||
        "Sorry, I couldn't generate a reply right now. Please try again!";

      return res.status(200).json({ reply });
    }

    // =========================================================
    // MODE 2: CAREER PATH FINDER (returns { careers: [...] })
    // =========================================================
    const stream = String(body.stream || "Unpredicted").trim();
    const passion = String(body.passion || "").trim();
    const hobby = String(body.hobby || "").trim();
    const excludeTitles = Array.isArray(body.excludeTitles) ? body.excludeTitles : [];

    const careerPrompt = `You are a creative Indian career counselor for Class 10th-12th students.
Suggest exactly 5 unique, practical, and creative career paths in India for:
- Stream: ${stream}
- Passion: ${passion || "Not specified"}
- Hobby: ${hobby || "Not specified"}
${excludeTitles.length ? `- Do NOT repeat any of these titles: ${excludeTitles.join(", ")}` : ""}

Return ONLY valid JSON in this exact shape:
{
  "careers": [
    {
      "title": "Career Title",
      "salary": "₹4–8 LPA (starting) • ₹12–25 LPA (experienced)",
      "fit": "2 short sentences explaining why it fits the student.",
      "skills": ["Skill 1", "Skill 2", "Skill 3", "Skill 4"],
      "steps": "Class 11–12 → Degree/Exam in India → Portfolio/Internship step."
    }
  ]
}`;

    const geminiRes = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: careerPrompt }] }],
        generationConfig: {
          temperature: 0.8,
          responseMimeType: "application/json"
        }
      })
    });

    const geminiData = await geminiRes.json();
    if (!geminiRes.ok) {
      return res.status(geminiRes.status).json({
        error: geminiData?.error?.message || "Gemini API career request failed."
      });
    }

    const rawText = geminiData?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = JSON.parse(rawText);
    return res.status(200).json(parsed);
  } catch (err) {
    console.error("api/career-ai error:", err);
    return res.status(500).json({ error: err?.message || "Internal server error" });
  }
}
