# RamyasShop — Demo Online Shop

> **This is a demo website, made only for learning.**
> It does not sell anything. All products, prices, brands, reviews and images are sample data.
> No real orders are placed, no payments are taken and nothing is shipped.
> Please do not enter real personal or payment details.

## About the project

RamyasShop is a practice project for learning how a full-stack web application is built and run.
It looks like an online shop so there is something realistic to build, but it is not a real business.

It covers topics such as:

- a **React** frontend with TypeScript and Vite
- a **Node.js** REST API with TypeScript
- a **PostgreSQL** database
- sign-in with tokens, an admin area and an English / German user interface
- running everything with **Docker Compose**, plus scripts for a test deployment on a server

## Run it on your computer

You need Docker Desktop. Then, in this folder:

```bash
docker compose up -d --build --wait
```

Open <http://localhost:4400> in your browser. The database is filled with sample data on the first start.

To stop it:

```bash
docker compose down
```

The default settings are for local use only. You can change the ports and other settings in a `.env` file;
never commit that file.

## Project layout

| Folder      | What it holds                                      |
| ----------- | -------------------------------------------------- |
| `frontend/` | React app (served by nginx in Docker)              |
| `backend/`  | Node.js API, database schema and sample data       |
| `deploy/`   | Scripts used to try out a deployment on a server   |

## Disclaimer

This project is for learning only. It is not a real shop and offers no products or services.
Any similarity to real products or brands is only for demonstration.

## License

See [LICENSE](LICENSE).
