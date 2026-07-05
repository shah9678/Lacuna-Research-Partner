"""Create a demo account you can log in with immediately.

    email:    demo@lacuna.ai
    password: research

Run once:  python seed.py
"""
from app.auth import hash_password
from app.billing import grant
from app.database import SessionLocal, init_db
from app.models import User

init_db()
db = SessionLocal()

email = "demo@lacuna.ai"
if not db.query(User).filter(User.email == email).first():
    user = User(email=email, password_hash=hash_password("research"),
                name="Demo Researcher", plan="researcher")
    db.add(user)
    db.commit()
    db.refresh(user)
    grant(db, user, 1000, "plan", "Demo credits")
    print(f"Created demo user {email} / research  (1000 credits)")
else:
    print("Demo user already exists.")
db.close()
