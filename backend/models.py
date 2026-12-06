"""Pydantic models for REST API requests, responses, and Gemini Structured Output."""
from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


class ReviewRequest(BaseModel):
    rating: int = Field(..., ge=1, le=4, description="1=Again, 2=Hard, 3=Good, 4=Easy")


class CreateWordRequest(BaseModel):
    headword: str = Field(..., min_length=1, max_length=120)
    ipa: str = ""
    pos: str = ""
    sublist: int = Field(default=0, ge=0, le=10)
    meaning_vi: str = Field(..., min_length=1)
    definition_en: str = ""
    related_forms: list[str] = Field(default_factory=list)
    example_en: str = ""
    example_vi: str = ""
    notes: str = ""


class UpdateWordRequest(BaseModel):
    notes: Optional[str] = None
    meaning_vi: Optional[str] = None
    definition_en: Optional[str] = None
    example_en: Optional[str] = None
    example_vi: Optional[str] = None
    ipa: Optional[str] = None
    pos: Optional[str] = None


class GenerateQuizRequest(BaseModel):
    card_ids: list[int] = Field(default_factory=list)
    difficulty: Literal["band65", "band75"] = "band75"


class SubmitQuizRequest(BaseModel):
    answers: dict[str, str] = Field(default_factory=dict)
    weak_card_ids: list[int] = Field(default_factory=list)


class EvaluateSentenceRequest(BaseModel):
    words: list[str] = Field(default_factory=list)
    prompt: str = ""
    sentence: str = Field(..., min_length=3, max_length=2000)


class MilestoneToggleRequest(BaseModel):
    is_completed: bool


class BandScoreCreateRequest(BaseModel):
    recorded_date: str
    listening: float = Field(..., ge=0.0, le=9.0)
    reading: float = Field(..., ge=0.0, le=9.0)
    writing: float = Field(..., ge=0.0, le=9.0)
    speaking: float = Field(..., ge=0.0, le=9.0)
    note: str = ""


class KeywordCreateRequest(BaseModel):
    source_test: str = Field(..., min_length=1)
    question_keyword: str = Field(..., min_length=1)
    passage_paraphrase: str = Field(..., min_length=1)
    note: str = ""


class ResourceCreateRequest(BaseModel):
    title: str = Field(..., min_length=1)
    url: str = Field(..., min_length=1)
    category: str = "online"
    sub_category: str = "Tự thêm"
    description: str = ""


class ResourceUpdateRequest(BaseModel):
    status: Optional[Literal["todo", "in_progress", "done"]] = None
    is_favorite: Optional[bool] = None


class SettingsUpdateRequest(BaseModel):
    daily_new_goal: Optional[int] = Field(default=None, ge=1, le=50)
    reminder_times: Optional[list[str]] = None
    notifications_enabled: Optional[bool] = None
    sound_enabled: Optional[bool] = None
    exam_date: Optional[str] = None
    gemini_model: Optional[str] = None
    gemini_api_key: Optional[str] = None
    gsheets_spreadsheet_id: Optional[str] = None
    user_name: Optional[str] = None


class GSheetsSyncRequest(BaseModel):
    spreadsheet_id: Optional[str] = None


# --- Gemini Structured Output Schemas ---

class QuizQuestionItem(BaseModel):
    id: str = Field(description="Unique question id like q1, q2...")
    type: Literal["context_cloze", "paraphrase_match", "word_family", "writing_prompt"]
    target_word: str = Field(description="Target AWL headword tested")
    question: str = Field(description="Question prompt in academic English (with clear instructions)")
    options: list[str] = Field(default_factory=list, description="4 options for MCQ types, empty list for writing_prompt")
    correct_answer: str = Field(default="", description="Exact matching string from options for MCQ, or sample answer hint for writing_prompt")
    explanation_vi: str = Field(description="Clear Vietnamese explanation of meaning, grammar, and collocation")
    ielts_tip: str = Field(description="Practical IELTS Reading/Writing tip in Vietnamese")


class GeneratedQuizPayload(BaseModel):
    title: str = Field(description="Short inspiring title for this practice set")
    questions: list[QuizQuestionItem] = Field(description="6 cohesive IELTS questions covering all target words")


class SentenceEvaluationPayload(BaseModel):
    score_out_of_10: int = Field(ge=1, le=10)
    estimated_band: str = Field(description="Estimated IELTS Lexical & Grammar band e.g. '6.5' or '7.5'")
    used_words_correctly: list[str] = Field(default_factory=list)
    grammar_feedback_vi: str = Field(description="Specific grammar feedback in Vietnamese")
    lexical_feedback_vi: str = Field(description="Vocabulary & collocation feedback in Vietnamese")
    improved_band_7_5_sentence: str = Field(description="Natural Band 7.5+ academic rewrite using the target words")
    encouragement_vi: str = Field(description="Short encouraging note in Vietnamese")
