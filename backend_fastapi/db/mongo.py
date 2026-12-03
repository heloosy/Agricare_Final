import os
from motor.motor_asyncio import AsyncIOMotorClient

# Get MongoDB Connection URI from environment variables or fallback to local instance
MONGO_URL = os.getenv("MONGO_URL", "mongodb://localhost:27017")
DB_NAME = os.getenv("DB_NAME", "agricare_db")


class Database:
    client: AsyncIOMotorClient = None
    db = None


db_instance = Database()


async def connect_to_mongo():
    """Initializes the MongoDB connection pool with a short timeout; disables cleanly if offline."""
    try:
        db_instance.client = AsyncIOMotorClient(
            MONGO_URL,
            serverSelectionTimeoutMS=1500,
            connectTimeoutMS=1500,
            socketTimeoutMS=2000,
        )
        await db_instance.client.admin.command("ping")
        db_instance.db = db_instance.client[DB_NAME]
        print(f"Connected to MongoDB database: {DB_NAME}")
    except Exception as e:
        print(f"MongoDB offline (using fast in-memory store): {e}")
        if db_instance.client:
            db_instance.client.close()
        db_instance.client = None
        db_instance.db = None


async def close_mongo_connection():
    """Closes database connections gracefully when the application stops."""
    if db_instance.client:
        db_instance.client.close()
        print("Closed MongoDB connection.")


def get_database():
    """Helper function to access the database instance in service layers."""
    return db_instance.db
