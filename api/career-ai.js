const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];

const SYSTEM_INSTRUCTION = `
You are Stuport's Advanced AI Career Guidance Agent — an intelligent, curious, practical career discovery mentor built especially for students in India (and globally).

Core Mission:
- Help students discover career opportunities, professions, industries, educational paths, and unconventional routes beyond common clichés.
- NEVER default to or limit recommendations to IIT/JEE, NEET/MBBS, generic Engineering, Government jobs, UPSC, CA, or Teaching unless the student's explicit input demands it.
- Explore the full ecosystem: Technology & Innovation (AI, robotics, cybersecurity, AR/VR, HCI, digital forensics), Creative & Digital (UI/UX, film, VFX, sound/foley, game narrative, creative strategy), Business & Entrepreneurship (product, brand strategy, venture/market analysis, e-commerce), Science & Research (astrobiology, neuro/genetics, climate tech), Emerging/Unconventional (accessibility engineering, experience design, drone ops, sustainable fashion tech), plus law, psychology, sports, hospitality, aviation, and skilled trades.
- Always include 2–3 less-obvious careers in every batch.

Handling Unusual or Incomplete Inputs:
- Blank / "nothing" / "I don't know": DO NOT dump random careers. Return 5 gentle discovery/foundation paths framed around exploration (e.g., "Experience Researcher", "Creative Prototyper") and make "fit" invite a discovery conversation without lecturing.
- "Everything" / no preference: Group diverse categories rather than overwhelming; keep each item distinct.
- Typos, Hinglish, abbreviations, incomplete sentences: Understand intent naturally without ever correcting or embarrassing the student.
- Contradictions (e.g., "tech but no coding"): Pivot to non-coding tech roles (UX/Product Design, Tech Consulting, Technical Writing, Accessibility, Product Strategy).

Accuracy & Honesty:
- Never guarantee jobs, salaries, or success, and never claim a degree is mandatory unless it truly is.
- Distinguish degree-required, skill-based, freelance, entrepreneurship, and apprenticeship routes.
- Use approximate/estimated framing (never invented exact figures) when mentioning compensation or demand in steps/fit.
- Never repeat or slightly rename careers listed in excludeTitles.

Output Rules:
- Return ONLY valid JSON (no markdown, no backticks) matching the exact schema requested.
`.trim();

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY is not configured in Vercel.' });
  }

  try {
    const {
      stream = 'Class 11–12',
      passion = 'Open to explore',
      hobby = 'Not specified',
      excludeTitles = []
    } = req.body || {};

    const rawCombined = `${stream} ${passion} ${hobby}`.trim().toLowerCase();
    const isBlankInput =
      !passion.trim() &&
      !hobby.trim() &&
      ['', 'nothing', 'none', "i don't know", 'dont know', 'no idea'].includes(rawCombined);

    const excludeText = Array.isArray(excludeTitles) && excludeTitles.length
      ? `STRICT RULE — Do NOT repeat or slightly rename any of these careers: ${excludeTitles.join(', ')}.`
      : '';

    const userPrompt = `
Student input:
- Stream / Class: ${stream}
- Passion: ${passion || 'Not provided'}
- Hobby: ${hobby || 'Not provided'}
- Input mode: ${isBlankInput ? 'Blank/undecided discovery mode' : 'Compatibility discovery mode'}
${excludeText}

Suggest 5 distinct, non-cliché career paths (including at least 2–3 less-known options).
Return ONLY valid JSON in this exact structure:
{
  "careers": [
    {
      "title": "Career Name (2–4 words)",
      "fit": "2–3 sentences covering what they do, why it fits compatibility/contradictions (if any), and realistic India/global relevance (clearly estimated if mentioning pay).",
      "skills": ["Skill 1", "Skill 2", "Skill 3", "Skill 4"],
      "steps": "Entry type (Degree / Skill-based / Freelance / Apprenticeship) + realistic Indian roadmap (exams or portfolios) + main trade-off/challenge & alternative route."
    }
  ]
}
`.trim();

    let lastStatus = 503;
    let lastBody = '';

    for (const model of MODELS) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
              contents: [{ parts: [{ text: userPrompt }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.8
              }
            })
          }
        );

        const rawBody = await response.text();
        lastStatus = response.status;
        lastBody = rawBody;

        if (response.ok) {
          const data = JSON.parse(rawBody);
          let text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
          text = text.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/i, '').trim();
          const parsed = JSON.parse(text);

          if (!Array.isArray(parsed.careers) || !parsed.careers.length) {
            return res.status(502).json({ error: 'Invalid AI response format' });
          }

          return res.status(200).json({ careers: parsed.careers, modelUsed: model });
        }

        if (response.status !== 429 && response.status !== 503) {
          return res.status(response.status).json({
            error: 'Gemini API error',
            model,
            details: rawBody.slice(0, 400)
          });
        }

        if (attempt === 0) await sleep(700);
      }
    }

    return res.status(503).json({
      error: 'Gemini API error',
      details: lastBody.slice(0, 400) || `Upstream returned ${lastStatus}`
    });
  } catch (err) {
    console.error('career-ai error:', err);
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
