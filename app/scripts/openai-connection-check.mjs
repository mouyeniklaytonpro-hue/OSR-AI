const apiKey = process.env.OPENAI_API_KEY;

if (!apiKey?.trim()) {
  console.error("OPENAI_API_KEY est absente de l'environnement serveur.");
  process.exitCode = 1;
} else {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      messages: [{ role: "user", content: "Réponds uniquement par OK." }],
      max_tokens: 30,
    }),
  });

  if (!response.ok) {
    console.error(`Échec de l'appel OpenAI (HTTP ${response.status}).`);
    process.exitCode = 1;
  } else {
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;

    if (typeof content !== "string" || !content.trim()) {
      console.error("OpenAI a retourné une réponse vide ou invalide.");
      process.exitCode = 1;
    } else {
      console.log(`Connexion OpenAI réussie : ${content.trim()}`);
    }
  }
}
