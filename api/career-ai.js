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

Return ONLY valid JSON (no markdown, no backticks) in this exact structure:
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

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.8
          }
        })
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      return res.status(response.status).json({ error: 'Gemini API error', details: errText });
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(rawText);

    if (!Array.isArray(parsed.careers) || !parsed.careers.length) {
      return res.status(502).json({ error: 'Invalid AI response format' });
    }

    return res.status(200).json({ careers: parsed.careers });
  } catch (err) {
    return res.status(500).json({ error: err.message || 'Internal server error' });
  }
}
