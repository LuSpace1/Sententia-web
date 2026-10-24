import uuid

from django.conf import settings
from django.db import models


class Conversation(models.Model):
    """Conversación legal persistente, siempre asociada a un usuario."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="conversations",
    )
    title = models.CharField(max_length=200, default="Nueva consulta legal")
    is_pinned = models.BooleanField(default=False)
    is_hidden = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-is_pinned", "-updated_at"]
        indexes = [
            models.Index(fields=["user", "-updated_at"]),
            models.Index(fields=["user", "is_hidden"]),
        ]

    def __str__(self) -> str:
        return self.title


class Message(models.Model):
    """Mensaje de una conversación con las fuentes que respaldan la respuesta."""

    class Role(models.TextChoices):
        USER = "user", "Usuario"
        ASSISTANT = "assistant", "Asistente"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    conversation = models.ForeignKey(
        Conversation,
        on_delete=models.CASCADE,
        related_name="messages",
    )
    role = models.CharField(max_length=16, choices=Role.choices)
    content = models.TextField()
    sources = models.JSONField(default=list, blank=True)
    next_steps = models.JSONField(default=list, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]

    def __str__(self) -> str:
        return f"{self.conversation_id} · {self.role}"


class UserDocument(models.Model):
    """Documento privado de un usuario, indexado en una colección aislada."""

    class Status(models.TextChoices):
        PROCESSING = "processing", "Procesando"
        READY = "ready", "Listo"
        ERROR = "error", "Error"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="documents",
    )
    original_name = models.CharField(max_length=255)
    stored_path = models.CharField(max_length=500)
    size = models.PositiveIntegerField(default=0)
    chunk_count = models.PositiveIntegerField(default=0)
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PROCESSING,
    )
    error = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["user", "status"]),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} · {self.original_name}"


class UserPreference(models.Model):
    """Preferencias de trabajo del usuario, persistentes entre sesiones."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="preferences",
    )
    student_mode = models.BooleanField(default=False)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self) -> str:
        return f"Preferencias de {self.user_id}"


class CorpusDocument(models.Model):
    """Metadatos formales de vigencia para un documento del corpus compartido."""

    class Status(models.TextChoices):
        UNKNOWN = "unknown", "Vigencia no registrada"
        CURRENT = "current", "Vigente"
        PARTIAL = "partial", "Vigencia parcial"
        REPEALED = "repealed", "Derogado"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    filename = models.CharField(max_length=255, unique=True)
    title = models.CharField(max_length=255)
    version = models.CharField(max_length=120, blank=True, default="")
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.UNKNOWN,
    )
    effective_from = models.DateField(null=True, blank=True)
    effective_until = models.DateField(null=True, blank=True)
    official_url = models.URLField(max_length=500, blank=True, default="")
    notes = models.TextField(blank=True, default="")
    is_present = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["title"]

    def __str__(self) -> str:
        return self.title

    def source_metadata(self) -> dict:
        return {
            "status": self.status,
            "status_label": self.get_status_display(),
            "version": self.version or None,
            "effective_from": self.effective_from.isoformat() if self.effective_from else None,
            "effective_until": self.effective_until.isoformat() if self.effective_until else None,
            "url": self.official_url or None,
            "notes": self.notes or None,
        }


class DocumentDraft(models.Model):
    """Borrador legal generado a partir de una conversación."""

    class Type(models.TextChoices):
        CLAIM_LETTER = "claim_letter", "Carta de reclamo"
        DEMAND = "demand", "Demanda"
        PROTECTION = "protection", "Recurso de protección"
        CONTRACT = "contract", "Contrato"
        POWER = "power", "Poder"
        OTHER = "other", "Otro documento"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="drafts",
    )
    conversation = models.ForeignKey(
        Conversation,
        on_delete=models.CASCADE,
        related_name="drafts",
    )
    document_type = models.CharField(max_length=32, choices=Type.choices)
    title = models.CharField(max_length=200)
    content = models.TextField()
    instructions = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["conversation", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.conversation_id} · {self.get_document_type_display()}"


class DocumentReview(models.Model):
    """Revisión de un documento privado con hallazgos y fuentes de apoyo."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="document_reviews",
    )
    document = models.ForeignKey(
        UserDocument,
        on_delete=models.CASCADE,
        related_name="reviews",
    )
    document_type = models.CharField(max_length=120)
    summary = models.TextField()
    findings = models.JSONField(default=list, blank=True)
    next_steps = models.JSONField(default=list, blank=True)
    sources = models.JSONField(default=list, blank=True)
    markdown = models.TextField()
    used_llm = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["user", "-created_at"]),
            models.Index(fields=["document", "-created_at"]),
        ]

    def __str__(self) -> str:
        return f"{self.document_id} · {self.document_type}"


class MessageFeedback(models.Model):
    """Valoración de una respuesta, opcionalmente ligada a una fuente concreta."""

    class Rating(models.TextChoices):
        HELPFUL = "helpful", "Útil"
        NOT_HELPFUL = "not_helpful", "No útil"

    class Reason(models.TextChoices):
        INACCURATE = "inaccurate", "Información incorrecta"
        INCOMPLETE = "incomplete", "Respuesta incompleta"
        OUTDATED = "outdated", "Información desactualizada"
        WRONG_SOURCE = "wrong_source", "Fuente incorrecta"
        OTHER = "other", "Otro motivo"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    message = models.ForeignKey(
        Message,
        on_delete=models.CASCADE,
        related_name="feedbacks",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="message_feedbacks",
    )
    rating = models.CharField(max_length=16, choices=Rating.choices)
    reason = models.CharField(max_length=20, choices=Reason.choices, blank=True, default="")
    source_id = models.CharField(max_length=64, blank=True, default="")
    comment = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["message", "user"],
                name="unique_feedback_per_message_user",
            ),
        ]
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"{self.message_id} · {self.rating}"
