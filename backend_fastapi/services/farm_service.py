from datetime import datetime
from bson import ObjectId
from db.mongo import get_database

class FarmService:
    async def create_profile(self, farm_data: dict) -> str:
        db = get_database()
        if db is None:
            return "mock_profile_id"
        record = farm_data.copy()
        record["created_at"] = datetime.utcnow()
        result = await db["farm_profiles"].insert_one(record)
        return str(result.inserted_id)

    async def get_profile(self, profile_id: str) -> dict:
        db = get_database()
        if db is None:
            return {"full_name": "Sample Farmer", "location": "India", "land_area": 5.0, "soil_type": "Loam"}
        try:
            record = await db["farm_profiles"].find_one({"_id": ObjectId(profile_id)})
            if not record:
                record = await db["farm_profiles"].find_one({"farm_profile_id": profile_id})
            return record or {}
        except Exception:
            return {}

farm_service = FarmService()

async def create_farmer_profile(farm_data: dict) -> dict:
    db = get_database()
    record = farm_data.copy()
    record["created_at"] = datetime.utcnow()
    result = await db["farms"].insert_one(record)
    record["id"] = str(result.inserted_id)
    if "_id" in record:
        del record["_id"]
    return record

async def get_farmer_profile(farm_id: str) -> dict:
    db = get_database()
    record = await db["farms"].find_one({"_id": ObjectId(farm_id)})
    if record:
        record["id"] = str(record["_id"])
        del record["_id"]
    return record