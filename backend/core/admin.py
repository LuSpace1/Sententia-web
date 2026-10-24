from django.contrib import admin

from .models import (
    Conversation,
    CorpusDocument,
    DocumentDraft,
    DocumentReview,
    Message,
    MessageFeedback,
    UserDocument,
    UserPreference,
)


@admin.register(Conversation)
class ConversationAdmin(admin.ModelAdmin):
    list_display = ("title", "user", "is_pinned", "is_hidden", "updated_at")
    list_filter = ("is_pinned", "is_hidden")
    search_fields = ("title", "user__username")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ("conversation", "role", "created_at")
    list_filter = ("role",)
    search_fields = ("content",)
    readonly_fields = ("id", "created_at")


@admin.register(UserDocument)
class UserDocumentAdmin(admin.ModelAdmin):
    list_display = ("original_name", "user", "status", "chunk_count", "created_at")
    list_filter = ("status",)
    search_fields = ("original_name", "user__username")
    readonly_fields = ("id", "created_at")


@admin.register(UserPreference)
class UserPreferenceAdmin(admin.ModelAdmin):
    list_display = ("user", "student_mode", "updated_at")
    list_filter = ("student_mode",)
    search_fields = ("user__username",)


@admin.register(CorpusDocument)
class CorpusDocumentAdmin(admin.ModelAdmin):
    list_display = ("title", "filename", "status", "version", "is_present", "updated_at")
    list_filter = ("status", "is_present")
    search_fields = ("title", "filename", "version", "official_url", "notes")
    readonly_fields = ("id", "created_at", "updated_at")


@admin.register(DocumentDraft)
class DocumentDraftAdmin(admin.ModelAdmin):
    list_display = ("title", "document_type", "user", "conversation", "created_at")
    list_filter = ("document_type",)
    search_fields = ("title", "user__username", "conversation__title")
    readonly_fields = ("id", "created_at")


@admin.register(DocumentReview)
class DocumentReviewAdmin(admin.ModelAdmin):
    list_display = ("document", "document_type", "user", "used_llm", "created_at")
    list_filter = ("document_type", "used_llm")
    search_fields = ("document__original_name", "user__username", "summary")
    readonly_fields = ("id", "created_at")


@admin.register(MessageFeedback)
class MessageFeedbackAdmin(admin.ModelAdmin):
    list_display = ("message", "user", "rating", "reason", "source_id", "created_at")
    list_filter = ("rating", "reason")
    search_fields = ("user__username", "comment", "source_id")
    readonly_fields = ("id", "created_at", "updated_at")
