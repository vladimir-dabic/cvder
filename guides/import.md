# Importing an existing CV

Use when: a message asks to import a CV from extracted text.

1. Split the text into: profile (name, headline, email, phone, location, links, summary) and sections.
2. Section types: `experience` (jobs, internships, volunteering), `education`, `skills` (one item per group, e.g. "Frontend: React, TypeScript"), `text` (languages, certificates, anything else).
3. Per job/school item: title (position/degree), org, location, from, to (keep dates as written; "present" for current), bullets.
4. Keep the user's wording. Fix only obvious extraction damage (broken lines, hyphenation, stray page numbers). Don't rewrite, don't improve, don't invent.
5. Write it with one `import_cv` call.
6. Reply with what you imported and anything you weren't sure about (unclear dates, a block you couldn't place).
