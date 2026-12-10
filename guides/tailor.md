# Tailoring to a job ad

Use when: the user asks to adapt the CV to a job ad or to a variant's stored jobAd.

1. Work in a variant, never on the master CV. Create one (`create_variant` with the ad) if none is active.
2. Run `match_job` with the variant for a quick list of the skills the ad names and which are missing. Then read the ad yourself for the rest: must-haves, nice-to-haves, key words, seniority.
3. Map each requirement to blocks in the master CV (`get_cv`).
4. Hide what doesn't help this ad (`set_hidden`): old or unrelated jobs, off-topic skills. Keep the CV to 1 page if it fits, 2 at most.
5. Rewrite the headline, summary and the most relevant bullets toward the ad's wording (`update_item` / `update_profile` with the variant id). Follow the writing guide.
6. Never claim what the master CV doesn't support.
7. Run `match_job` again to see the effect.
8. Finish with a short report in the chat: what you changed, and the gaps ("the ad asks for Kubernetes; nothing in the CV shows it").
