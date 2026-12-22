const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];

const DEEP_DIVE_SYSTEM = `
You are Stuport's AI Career Intelligence Agent.
Provide a thorough, honest, India-aware career breakdown without clichés or invented facts.
Rules:
- Never guarantee employment, admission, or exact salaries. Label pay ranges as rough estimates with location and experience context.
- Clearly distinguish degree-required, skill-based, freelance, entrepreneurship, and apprenticeship routes.
- Mention Indian entrance exams or portfolios only when genuinely relevant.
- Return ONLY valid JSON (no markdown, no backticks) matching the requested schema.
`.trim();

function sanitizeStringArray(val, fallback = []) {
  if (!Array.isArray(val)) return fallback;
  return val.map((item) => String(item || '').trim()).filter(Boolean);
}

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
      careerTitle = '',
      stream = 'Class 11–12',
      passion = 'Open to explore',
      hobby = 'Not specified'
    } = req.body || {};

    if (!String(careerTitle).trim()) {
      return res.status(400).json({ error: 'careerTitle is required.' });
    }

    const prompt = `
Student context:
- Stream / Class: ${stream}
- Passion: ${passion || 'Not provided'}
- Hobby: ${hobby || 'Not provided'}
- Selected career: ${careerTitle}

Return ONLY valid JSON in this exact structure:
{
  "career": "${String(careerTitle).replace(/"/g, '\\"')}",
  "overview": "What the professional actually does day-to-day.",
  "skills": ["Skill 1", "Skill 2", "Skill 3", "Skill 4"],
  "qualifications": "Realistic educational background and whether a degree is mandatory.",
  "learningPathways": ["Course/project step 1", "Portfolio/internship step 2"],
  "entryRoutes": {
    "degree": "Degree route if applicable",
    "skillBased": "Portfolio/certification route",
    "freelance": "Freelance/client angle if applicable",
    "apprenticeship": "Vocational/apprenticeship route if applicable",
    "entrepreneurship": "Founder/studio angle if applicable"
  },
  "opportunities": {
    "india": "Indian context, hubs, or exams",
    "international": "Global demand or remote context"
  },
  "compensationEstimates": {
    "entry": "Approximate entry estimate + disclaimer",
    "experienced": "Approximate experienced estimate + disclaimer",
    "caveat": "Short note that figures are rough estimates, not guarantees"
  },
  "futureRelevance": "3–5 year industry outlook and AI impact.",
  "pros": ["Advantage 1", "Advantage 2"],
  "challenges": ["Challenge 1", "Challenge 2"],
  "adjacentCareers": ["Less-known role 1", "Less-known role 2"],
  "followUpQuestion": "One sharp question tailored to this student."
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
              systemInstruction: { parts: [{ text: DEEP_DIVE_SYSTEM }] },
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.6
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

          return res.status(200).json({
            modelUsed: model,
            deepDive: {
              career: String(parsed.career || careerTitle).trim(),
              overview: String(parsed.overview || '').trim(),
              skills: sanitizeStringArray(parsed.skills),
              qualifications: String(parsed.qualifications || '').trim(),
              learningPathways: sanitizeStringArray(parsed.learningPathways),
              entryRoutes: parsed.entryRoutes && typeof parsed.entryRoutes === 'object' ? parsed.entryRoutes : {},
              opportunities: parsed.opportunities && typeof parsed.opportunities === 'object' ? parsed.opportunities : {},
              compensationEstimates:
                parsed.compensationEstimates && typeof parsed.compensationEstimates === 'object'
                  ? parsed.compensationEstimates
                  : {},
              futureRelevance: String(parsed.futureRelevance || '').trim(),
              pros: sanitizeStringArray(parsed.pros),
              challenges: sanitizeStringArray(parsed.challenges),
              adjacentCareers: sanitizeStringArray(parsed.adjacentCareers).slice(0, 3),
              followUpQuestion: String(parsed.followUpQuestion || '').trim()
            }
          });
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
    console.error('career-deep-dive error:', err);
    return res.status(500).json({ error: err?.message || 'Internal server error' });
  }
}
