# Putting Invictus Secret Santa online

You need Node.js 22 or newer and a Vercel account. You do not need any password or key from Sushil.

1. Unzip the file, open a terminal, and go into the `invictus-secret-santa` folder.

2. Sign in to Vercel:

       npx vercel@latest login

3. Deploy, and accept the default answer to each question:

       npx vercel@latest --prod

   The site is not ready yet. It still needs a database.

4. Add the database:
   - Open the new project at vercel.com and go to **Storage**.
   - Choose **Upstash**, then **Redis**, and the free plan. Pick Mumbai as the region if it is offered.
   - Connect it to this project, with **Production** selected.
   - If you are asked for a variable prefix, keep the default. The site looks for `KV_REST_API_URL` and `KV_REST_API_TOKEN`.

5. Deploy once more, so the site picks up the database:

       npx vercel@latest --prod

6. In the project's **Overview**, find the address under **Domains**. It looks like `your-project.vercel.app`.
   Use this one, not the longer address with random letters, which asks visitors to log in to Vercel.

7. Open that address in a private window with `/admin` at the end. You should see a box for the organiser password.

8. Send Sushil the address from step 6. Sushil does the rest.

## If something goes wrong

- **`/admin` shows an error (500):** the database is not connected to Production, or step 5 was missed.
- **Visitors are asked to log in to Vercel:** use the address from step 6. If it still asks, go to
  **Settings > Deployment Protection** and choose **Standard Protection**.
- **The build fails:** run step 5 again. If it still fails, send Sushil the last lines of the error.

## After the draw

Please do not change the code, `lib/organiser-lock.ts` or the database. That can stop everyone's boxes from opening,
and the draw would have to be done again.
