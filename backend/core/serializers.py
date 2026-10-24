from django.contrib.auth.models import User
from rest_framework import serializers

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


class UserSerializer(serializers.ModelSerializer):
    """Serializer para registro y representación de usuarios."""

    class Meta:
        model = User
        fields = ["id", "username", "email", "password"]
        extra_kwargs = {"password": {"write_only": True}}

    def create(self, validated_data):
        return User.objects.create_user(
            username=validated_data["username"],
            email=validated_data.get("email", ""),
            password=validated_data["password"],
        )


def _timestamp(value):
    return int(value.timestamp() * 1000) if value else None


class MessageFeedbackSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    sourceId = serializers.CharField(source="source_id", read_only=True)
    createdAt = serializers.SerializerMethodField()

    class Meta:
        model = MessageFeedback
        fields = ["id", "rating", "reason", "sourceId", "comment", "createdAt"]

    def get_createdAt(self, obj):
        return _timestamp(obj.created_at)


class MessageSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    nextSteps = serializers.JSONField(source="next_steps", read_only=True)
    createdAt = serializers.SerializerMethodField()
    feedback = serializers.SerializerMethodField()

    class Meta:
        model = Message
        fields = [
            "id",
            "role",
            "content",
            "sources",
            "nextSteps",
            "metadata",
            "feedback",
            "createdAt",
        ]

    def get_createdAt(self, obj):
        return _timestamp(obj.created_at)

    def get_feedback(self, obj):
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return None
        feedback = next(
            (item for item in obj.feedbacks.all() if item.user_id == user.id),
            None,
        )
        return MessageFeedbackSerializer(feedback).data if feedback else None


class ConversationSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    isPinned = serializers.BooleanField(source="is_pinned", required=False)
    isHidden = serializers.BooleanField(source="is_hidden", required=False)
    createdAt = serializers.SerializerMethodField()
    updatedAt = serializers.SerializerMethodField()
    messages = MessageSerializer(many=True, read_only=True)

    class Meta:
        model = Conversation
        fields = [
            "id",
            "title",
            "isPinned",
            "isHidden",
            "createdAt",
            "updatedAt",
            "messages",
        ]

    def get_createdAt(self, obj):
        return _timestamp(obj.created_at)

    def get_updatedAt(self, obj):
        return _timestamp(obj.updated_at)


class UserDocumentSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    name = serializers.CharField(source="original_name", read_only=True)
    chunkCount = serializers.IntegerField(source="chunk_count", read_only=True)
    createdAt = serializers.SerializerMethodField()

    class Meta:
        model = UserDocument
        fields = ["id", "name", "size", "chunkCount", "status", "error", "createdAt"]

    def get_createdAt(self, obj):
        return _timestamp(obj.created_at)


class DocumentReviewSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    documentId = serializers.UUIDField(source="document_id", read_only=True)
    documentName = serializers.CharField(
        source="document.original_name",
        read_only=True,
    )
    documentType = serializers.CharField(source="document_type", read_only=True)
    nextSteps = serializers.JSONField(source="next_steps", read_only=True)
    usedLlm = serializers.BooleanField(source="used_llm", read_only=True)
    createdAt = serializers.SerializerMethodField()

    class Meta:
        model = DocumentReview
        fields = [
            "id",
            "documentId",
            "documentName",
            "documentType",
            "summary",
            "findings",
            "nextSteps",
            "sources",
            "markdown",
            "usedLlm",
            "createdAt",
        ]

    def get_createdAt(self, obj):
        return _timestamp(obj.created_at)


class UserPreferenceSerializer(serializers.ModelSerializer):
    studentMode = serializers.BooleanField(source="student_mode", required=False)

    class Meta:
        model = UserPreference
        fields = ["studentMode", "updated_at"]


class CorpusDocumentSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    statusLabel = serializers.CharField(source="get_status_display", read_only=True)
    effectiveFrom = serializers.DateField(
        source="effective_from",
        allow_null=True,
        required=False,
    )
    effectiveUntil = serializers.DateField(
        source="effective_until",
        allow_null=True,
        required=False,
    )
    officialUrl = serializers.URLField(
        source="official_url",
        allow_blank=True,
        required=False,
    )
    isPresent = serializers.BooleanField(source="is_present", read_only=True)
    updatedAt = serializers.SerializerMethodField()

    class Meta:
        model = CorpusDocument
        fields = [
            "id",
            "filename",
            "title",
            "version",
            "status",
            "statusLabel",
            "effectiveFrom",
            "effectiveUntil",
            "officialUrl",
            "notes",
            "isPresent",
            "updatedAt",
        ]
        read_only_fields = ["filename", "isPresent", "updatedAt"]

    def get_updatedAt(self, obj):
        return _timestamp(obj.updated_at)

    def validate(self, attrs):
        effective_from = attrs.get("effective_from", getattr(self.instance, "effective_from", None))
        effective_until = attrs.get("effective_until", getattr(self.instance, "effective_until", None))
        if effective_from and effective_until and effective_until < effective_from:
            raise serializers.ValidationError(
                {"effectiveUntil": "La fecha de término no puede ser anterior a la de inicio."}
            )
        return attrs


class DocumentDraftSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(read_only=True)
    documentType = serializers.CharField(source="document_type", read_only=True)
    documentTypeLabel = serializers.CharField(
        source="get_document_type_display",
        read_only=True,
    )
    createdAt = serializers.SerializerMethodField()

    class Meta:
        model = DocumentDraft
        fields = [
            "id",
            "conversation",
            "documentType",
            "documentTypeLabel",
            "title",
            "content",
            "instructions",
            "createdAt",
        ]

    def get_createdAt(self, obj):
        return _timestamp(obj.created_at)
