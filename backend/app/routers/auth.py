from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.security import OAuth2PasswordRequestForm

from .. import metering, store
from ..auth import (
    MIN_PASSWORD_LENGTH,
    create_access_token,
    dummy_verify,
    get_current_user,
    hash_password,
    verify_password,
)
from ..config import PLANS
from ..schemas import SignupIn, Token, UserOut

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/signup", response_model=Token)
async def signup(body: SignupIn):
    if len(body.password) < MIN_PASSWORD_LENGTH:
        raise HTTPException(
            422, f"Password must be at least {MIN_PASSWORD_LENGTH} characters.")
    if await store.get_user_by_email(body.email):
        raise HTTPException(400, "That email is already registered.")

    user = await store.create_user(
        email=str(body.email).strip().lower(),
        password_hash=hash_password(body.password),
        name=body.name,
    )
    await metering.grant(
        user, PLANS["free"]["monthly_credits"], "plan", "Explorer welcome credits")
    return Token(access_token=create_access_token(user["id"]))


@router.post("/login", response_model=Token)
async def login(form: OAuth2PasswordRequestForm = Depends()):
    user = await store.get_user_by_email(form.username)
    if not user:
        # Spend the same time as a real verification so a missing account is not
        # distinguishable by response latency.
        dummy_verify()
        raise HTTPException(401, "Wrong email or password.")
    if not verify_password(form.password, user["password_hash"]):
        raise HTTPException(401, "Wrong email or password.")
    return Token(access_token=create_access_token(user["id"]))


@router.get("/me", response_model=UserOut)
async def me(user: dict = Depends(get_current_user)):
    # A Lab seat should see the pool it actually spends from, not its own
    # dormant personal balance.
    return {**user, "credits": await metering.current_balance(user)}
