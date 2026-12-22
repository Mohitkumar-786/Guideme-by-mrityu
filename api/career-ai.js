const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen'];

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

    const excludeText = Array.isArray(excludeTitles) && excludeTitles.length
      ? `Do NOT repeat any of these already-suggested careers: ${excludeTitles.join(', ')}.`
      : '';

    const prompt = `
You are an expert Indian student career counselor.
Suggest 5 unique, creative, practical career paths for an Indian student with this profile:
- Stream / Class: ${stream}
- Passion: ${passion}
- Hobby: ${hobby}
${excludeText}

Return ONLY valid JSON in this exact structure:
{
  "careers": [
    {
      "title": "Career Name",
      "fit": "2 sentences explaining why it fits this student.",
      "skills": ["Skill 1", "Skill 2", "Skill 3", "Skill 4"],
      "steps": "Practical Indian roadmap after 10th/12th including relevant exams or portfolios."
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
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: {
                responseMimeType: 'application/json',
                temperature: 0.7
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
