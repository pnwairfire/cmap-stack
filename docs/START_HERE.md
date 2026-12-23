# Start Here: Sharing Your Research Data Through CMAP

**This is a step-by-step guide for research groups who want to make their data easy for other people to find, map, and use.**

Most research data sits in files that only a few people know how to find or read. This guide shows you how to put yours on a website where it can be searched, seen on a map, and downloaded. AI tools can use it too.

You don't need a technical background to read this page. It explains the idea, the steps, and the help you will need. Each step links to detailed instructions for when you are ready.

---

## What is CMAP?

The [Simons Collaborative Marine Atlas Project (CMAP)](https://simonscmap.com) is a free website where scientists can search, map, and download ocean data from many different sources. It was built at the University of Washington's School of Oceanography, with support from the Simons Foundation. See [Ashkezari et al. (2021)](https://doi.org/10.1002/lom3.10439).

What makes it useful is that all the data is stored the same way. Satellite measurements, ship samples, and computer model results can all be searched in one place.

The software behind CMAP is open source, which means other groups can use it for their own data.

## What does that have to do with my data?

CMAP was built for the ocean, but the same approach works for other subjects. Our team, PNW AirFire, used it for wildfire, smoke, and air quality. We set up our own copy, filled it with our own data, and designed it to connect to the main CMAP site.

This guide explains how to do the same with your data, whether you study forests, rivers, the atmosphere, or something else.

## What do you end up with?

- **A website** where people can search your data by keyword, map it, chart it, and download it, with no programming.
- **Data in a common format.**
- **Answers from AI tools that come from your data**, instead of only from what the AI learned in training.
- **Control.** Your group runs its own copy and decides what goes in it.

## Will my data work?

Ask one question: **does each measurement have a time and a place?** If so, it should work. That includes all three of these:

- **Point data**, such as readings from monitoring stations
- **Gridded data**, such as computer model results
- **Polygon data** (outlines on a map), such as the edge of a wildfire or a smoke plume

---

## The steps

You can do steps 1 through 3 on one computer without paying for any hosting. You can stop there and decide later whether to go further.

### Step 1. Try it with our data

Set up a practice copy on your own computer, using our air quality data. You will see the finished website working and get a clear idea of what you are building.

**To let AI tools use your data,** turn on the MCP server when you start your copy. It is one setting (`--profile mcp` locally with Docker Compose, or `enable_mcp_server = true` in AWS). Any point or gridded dataset registered in your copy, now or later, is then available to AI tools such as Claude. They can read it but cannot change it. *(Polygon datasets appear in the catalog listing; dedicated AI tools for querying polygon shapes are planned for a future update.)*

**Instructions:**
- [Setting up a practice copy](tutorials/local-quickstart.md)
- [Connecting AI tools with the MCP server](how-to/use-mcp-server.md)

### Step 2. Get your data ready

Gather your files and decide what you want to share. Each measurement needs a time, a location, and units. You will also write a short description, say where the data came from, and choose some keywords so people can find it.

This step needs the person who knows the data best. It takes very little programming.

**Instructions:** [Preparing and loading your own data](tutorials/ingest-custom-dataset.md)

### Step 3. Load your data

Move your data from your files into the database behind the website. When this is done, you can search for your data and see it on a map.

> **This is the hardest part.** Every dataset has its own quirks: odd layouts, missing values, duplicate records, times that don't line up. It helps a great deal to have someone with **SQL and Python experience** (SQL is the language used to work with databases, and Python is a common programming language for handling data). An AI assistant can write a good first draft of the program that loads your data, and our instructions include a request you can paste in to get started. You will still want someone who can check the result and fix what goes wrong.

**Instructions:**
- [Preparing and loading your own data](tutorials/ingest-custom-dataset.md) *(for point and tabular datasets)*
- [How the data needs to be organized](explanation/data-model-and-airnow.md) *(including [polygon overlay tables](explanation/data-model-and-airnow.md#polygon-overlay-tables))*
- [How we load our own data](how-to/run-ingest-tasks.md), as an example

### Step 4. Put it online

Up to now, everything has been on one computer. To let other people use it, you move it to a cloud service, which is a company that rents out computers over the internet. We use Amazon Web Services (AWS), and our setup files are included. They contain our names and settings, so you will need to replace those with your own.

This step needs someone who has used AWS before. It also has a monthly cost, so look at that first.

**Instructions:**
- [What it costs and what AWS resources it uses](reference/infrastructure.md#estimated-costs)
- [Setting up an AWS account and putting your copy online](how-to/deploy-to-aws.md)

### Step 5. Connect it to the main CMAP site

Your copy can also be linked to the main CMAP site, so people there can find your data. This has to be arranged with the CMAP team, and we don't have written instructions for it yet. Please talk to us before you start this part.

**More information:** [How the pieces fit together](explanation/architecture.md)

---

## Who do you need?

One person may be able to do more than one of these jobs.

| Who | What they do | Steps |
| :--- | :--- | :--- |
| **Someone who knows the data** | Decides what to share, describes it, and checks that it looks right | 1, 2, 3 |
| **Someone with SQL and Python experience** | Loads the data and solves the problems that come up | 1, 3 |
| **Someone who has used AWS** | Puts it online and keeps it running | 4, 5 |

If you can only find help for one step, make it step 3.

---

## What we learned

- **Start small.** Get one dataset, or one year of data, working from start to finish before loading the rest.
- **Expect to rearrange your data.** Our air quality files had a column for each monitoring station. CMAP needs a row for each measurement.
- **Look for duplicates early.** CMAP allows only one record for each time and place, so repeated records will stop the loading.
- **Every record needs a depth, even on land.** This is left over from CMAP's ocean origins. If your data was collected at the surface, enter zero.
- **Find out how big your data is before you choose a database.** We outgrew the 10 GB limit of the entry-level version of ours and had to move to one that costs more to run.

---

## Questions?

Contact [Andy Chiodi](mailto:chiodi@uw.edu) (chiodi@uw.edu). We are glad to talk about whether your data is a good fit before you begin.

**Looking for technical details?** See the [full list of documents](README.md), the [overview of the code](../README.md), or the [MCP server code](../cmap-mcp).

---

*This guide was developed with support from the Collaborative Research in Earth System Science and Technology (CRESST) initiative at the University of Washington College of the Environment.*
