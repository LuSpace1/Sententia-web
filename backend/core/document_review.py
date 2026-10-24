"""Revisión automatizada y determinista de documentos legales privados.

El objetivo de este módulo es detectar señales de alerta verificables sin
depender de un modelo de lenguaje. La salida estructurada se usa tanto para la
interfaz como para construir un informe de respaldo cuando Ollama no está
disponible. El LLM solo puede redactar el informe; no decide qué hallazgos
existen.
"""

from __future__ import annotations

import re
import unicodedata


# Cada regla se evalúa sobre el texto normalizado (sin tildes y en minúsculas).
# Los spans del texto normalizado conservan la longitud del original, por lo que
# sirven para extraer el extracto real que verá la persona.
_RULES = [
    {
        "id": "waiver-rights",
        "severity": "high",
        "category": "Renuncia de derechos",
        "title": "Posible renuncia de derechos o acciones",
        "patterns": [
            r"renunci\w*[^.\n]{0,90}(derecho|indemniz|feriado|vacacion|prestaci|garant|reclamo|accion)",
            r"(derecho|indemniz|feriado|vacacion|prestaci|garant|reclamo|accion)[^.\n]{0,90}renunci",
        ],
        "exclude": [r"\bno\s+(?:se\s+)?renunci"],
        "explanation": (
            "El documento contiene una fórmula que podría implicar renunciar a "
            "derechos, indemnizaciones o acciones. Las renuncias anticipadas "
            "pueden ser limitadas o nulas según la materia y su alcance debe "
            "revisarse antes de firmar."
        ),
        "recommendation": (
            "Precisar qué derecho se renuncia, si es renunciable y qué "
            "alternativa existe. No firmar sin revisión profesional."
        ),
        "legalBasis": (
            "Principio de irrenunciabilidad y normas de protección aplicables "
            "(verificar la norma concreta en la fuente oficial)."
        ),
    },
    {
        "id": "unilateral-termination",
        "severity": "high",
        "category": "Término del acuerdo",
        "title": "Facultad de término unilateral",
        "patterns": [
            r"(terminar|termino|rescindir|rescision|resciliacion|dejar sin efecto)[^.\n]{0,70}(unilateral|sin expresion de causa|sin causa|a sola voluntad|discrecional)",
            r"(facultad|derecho)[^.\n]{0,45}(unilateral|discrecional)[^.\n]{0,45}(terminar|termino|rescindir)",
        ],
        "exclude": [
            r"\bno\s+(?:podra|tendra|sera)\b",
            r"\bsin\s+derecho\s+a\s+terminar\b",
        ],
        "explanation": (
            "Una de las partes podría poner término al acuerdo por su sola "
            "voluntad. Si no se regulan aviso previo, indemnización o causales, "
            "la posición de la otra parte queda expuesta."
        ),
        "recommendation": (
            "Exigir causales objetivas, aviso previo por escrito y una "
            "compensación o indemnización proporcional al término anticipado."
        ),
        "legalBasis": (
            "Normas sobre término de contratos y abuso de derecho (verificar "
            "la norma aplicable al tipo de contrato)."
        ),
    },
    {
        "id": "liability-waiver",
        "severity": "high",
        "category": "Responsabilidad",
        "title": "Exclusión o limitación amplia de responsabilidad",
        "patterns": [
            r"(exim\w*|liber\w*|no se hace responsable|no sera responsable)[^.\n]{0,90}(responsabilidad|dano|danos|perjuicio|perdida)",
            r"responsabilidad[^.\n]{0,45}(ilimitada|sin limite)",
        ],
        "exclude": [r"\bno\s+(?:se\s+)?exim"],
        "explanation": (
            "La cláusula podría dejar sin protección a una de las partes frente "
            "a incumplimientos, daños o perjuicios. Las exenciones totales de "
            "responsabilidad suelen tener límites legales."
        ),
        "recommendation": (
            "Delimitar la responsabilidad por dolo o culpa grave, establecer "
            "topes razonables y excluir solo los riesgos que realmente controla "
            "cada parte."
        ),
        "legalBasis": (
            "Normas sobre responsabilidad civil y cláusulas abusivas (verificar "
            "la norma y el tipo de relación)."
        ),
    },
    {
        "id": "jurisdiction-waiver",
        "severity": "high",
        "category": "Acceso a la justicia",
        "title": "Renuncia a fuero o jurisdicción",
        "patterns": [
            r"renunci\w*[^.\n]{0,80}(fuero|jurisdiccion|tribunal)",
            r"somet\w*[^.\n]{0,80}(tribunales? (extranjeros?|arbitrales?)|jurisdiccion (extranjera|arbitral))",
            r"(renuncia|privacion)[^.\n]{0,45}(accion judicial|recurso judicial)",
        ],
        "exclude": [r"\bno\s+(?:se\s+)?renunci"],
        "explanation": (
            "La persona podría quedar impedida de recurrir a los tribunales o "
            "verse obligada a litigar en un lugar especialmente inconveniente."
        ),
        "recommendation": (
            "Revisar si la renuncia es válida para este tipo de relación y, si "
            "es posible, mantener la competencia de los tribunales ordinarios."
        ),
        "legalBasis": (
            "Normas sobre competencia y acceso a la justicia (verificar la "
            "norma aplicable)."
        ),
    },
    {
        "id": "mandatory-arbitration",
        "severity": "medium",
        "category": "Resolución de conflictos",
        "title": "Cláusula de arbitraje",
        "patterns": [
            r"arbitraje[^.\n]{0,60}(obligatorio|exclusivo)",
            r"(obligatorio|exclusivo)[^.\n]{0,60}arbitraje",
            r"tribunal arbitral",
        ],
        "exclude": [r"\bno\s+(?:es|sera)\s+obligatorio\b"],
        "explanation": (
            "El conflicto se sometería a arbitraje. Conviene revisar quién "
            "designa al árbitro, cuánto cuesta y si existe renuncia a reclamos "
            "ante la justicia ordinaria."
        ),
        "recommendation": (
            "Negociar un procedimiento claro, con árbitro imparcial, costos "
            "conocidos y posibilidad de revisión judicial cuando corresponda."
        ),
        "legalBasis": (
            "Normas sobre arbitraje y cláusulas compromisorias (verificar la "
            "norma aplicable)."
        ),
    },
    {
        "id": "penalty",
        "severity": "medium",
        "category": "Cobros y sanciones",
        "title": "Multas, penalidades o intereses que conviene cuantificar",
        "patterns": [
            r"(multa|penalidad|clausula penal|interes moratorio)[^.\n]{0,80}(%|uf|utm|\$|peso)",
            r"(multa|penalidad|interes moratorio)[^.\n]{0,60}(diari|mensual|por dia|por mes)",
        ],
        "explanation": (
            "El documento contempla cobros adicionales. Sin un tope o una "
            "fórmula clara, el monto final puede volverse desproporcionado."
        ),
        "recommendation": (
            "Verificar la tasa, la base de cálculo, el tope máximo y el "
            "procedimiento de cobro. Comparar con la ley aplicable."
        ),
        "legalBasis": (
            "Normas sobre cláusula penal e intereses (verificar la norma y la "
            "tasa máxima permitida)."
        ),
    },
    {
        "id": "automatic-renewal",
        "severity": "medium",
        "category": "Duración",
        "title": "Renovación automática",
        "patterns": [
            r"(renov\w*|prorrog\w*)[^.\n]{0,50}(automatic\w*|tacita)",
            r"(prorroga|renovacion)[^.\n]{0,30}(automatica|tacita)",
        ],
        "exclude": [r"\bno\s+(?:se\s+)?renov"],
        "explanation": (
            "El acuerdo podría extenderse sin una nueva manifestación de "
            "voluntad. La persona debe recordar la fecha límite para avisar lo "
            "contrario."
        ),
        "recommendation": (
            "Agregar un recordatorio de término, exigir aviso escrito con "
            "anticipación y dejar constancia de la fecha de renovación."
        ),
        "legalBasis": (
            "Normas sobre prórroga y término del contrato aplicable (verificar "
            "la norma)."
        ),
    },
    {
        "id": "exclusivity",
        "severity": "medium",
        "category": "Libertad económica",
        "title": "Exclusividad o restricción de competencia",
        "patterns": [
            r"(exclusividad|exclusivo)[^.\n]{0,70}(prohib|no podra|oblig|imped)",
            r"(no competencia|competencia desleal)[^.\n]{0,70}(despues|posterior|termino|finalizacion)",
        ],
        "exclude": [r"\bno\s+(?:habra|existe|se\s+otorga)\s+exclusividad\b"],
        "explanation": (
            "La cláusula puede limitar la actividad profesional o comercial de "
            "la persona. Debe revisarse su duración, territorio y necesidad "
            "para el negocio."
        ),
        "recommendation": (
            "Acotar la exclusividad a un territorio, plazo y actividad "
            "concretos, y prever una compensación si impide trabajar."
        ),
        "legalBasis": (
            "Normas sobre libre competencia y restricciones contractuales "
            "(verificar la norma aplicable)."
        ),
    },
    {
        "id": "data-protection",
        "severity": "low",
        "category": "Datos personales",
        "title": "Tratamiento de datos personales",
        "patterns": [
            r"(datos personales|datos sensibles|tratamiento de datos|transferencia de datos)",
            r"(consentimiento|autorizacion)[^.\n]{0,60}(datos|informacion personal)",
        ],
        "explanation": (
            "El documento menciona datos personales. Conviene revisar qué datos "
            "se recogen, para qué se usan, con quién se comparten y cómo se "
            "eliminan."
        ),
        "recommendation": (
            "Exigir finalidad determinada, consentimiento informado cuando "
            "corresponda, medidas de seguridad y un plazo de conservación."
        ),
        "legalBasis": (
            "Normativa chilena de protección de datos personales (verificar la "
            "ley vigente y sus reglas de entrada en vigor)."
        ),
    },
    {
        "id": "confidentiality",
        "severity": "low",
        "category": "Confidencialidad",
        "title": "Obligación de confidencialidad amplia",
        "patterns": [
            r"confidencialidad[^.\n]{0,80}(indefinid|perpetu|sin limite|permanente)",
        ],
        "explanation": (
            "La obligación de reserva puede ser más amplia que la información "
            "realmente sensible y sobrevivir innecesariamente al término del "
            "acuerdo."
        ),
        "recommendation": (
            "Definir qué información es confidencial, excluir la información "
            "pública y fijar un plazo razonable de vigencia."
        ),
        "legalBasis": (
            "Normas sobre secreto y confidencialidad contractual (verificar la "
            "norma aplicable)."
        ),
    },
    {
        "id": "blank-fields",
        "severity": "high",
        "category": "Formalidades",
        "title": "Campos pendientes de completar",
        "patterns": [
            r"\[completar[^\]]*\]",
            r"_{4,}",
            r"\bxxx+\b",
        ],
        "explanation": (
            "El documento conserva espacios o marcadores sin completar. Un "
            "documento incompleto no permite evaluar correctamente las "
            "obligaciones ni las partes involucradas."
        ),
        "recommendation": (
            "Completar todos los campos antes de firmar y eliminar los "
            "marcadores de borrador."
        ),
        "legalBasis": (
            "Requisitos de validez y consentimiento del acto o contrato "
            "(verificar la norma aplicable)."
        ),
    },
]

_MISSING_CHECKS = [
    {
        "id": "missing-signature",
        "severity": "medium",
        "category": "Formalidades",
        "title": "No se advierte fórmula de firma",
        "pattern": r"firma|firmado|suscrib|comparecen|otorgan|celebr",
        "explanation": (
            "No se encontró una mención expresa a la firma o suscripción del "
            "documento. La firma es la forma habitual de manifestar el "
            "consentimiento y su ausencia debe verificarse."
        ),
        "recommendation": (
            "Incorporar nombre, identificación y firma de todas las partes, "
            "además de la fecha de suscripción."
        ),
        "legalBasis": (
            "Requisitos de forma y prueba del acto o contrato (verificar la "
            "norma aplicable)."
        ),
    },
    {
        "id": "missing-date",
        "severity": "low",
        "category": "Formalidades",
        "title": "No se advierte fecha del documento",
        "pattern": r"\bfecha\b|\bdia\b|\bmes\b|\bano\b|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre|santiago|\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b",
        "explanation": (
            "La fecha permite determinar desde cuándo rigen las obligaciones y "
            "calcular plazos. Si no aparece, conviene incorporarla."
        ),
        "recommendation": (
            "Agregar la fecha completa de suscripción y, si corresponde, la "
            "fecha de inicio de vigencia."
        ),
        "legalBasis": (
            "Normas sobre cómputo de plazos y vigencia del acto (verificar la "
            "norma aplicable)."
        ),
    },
    {
        "id": "missing-identification",
        "severity": "low",
        "category": "Formalidades",
        "title": "No se advierte identificación formal de las partes",
        "pattern": r"\brut\b|\brun\b|cedula|pasaporte",
        "explanation": (
            "No se encontró una referencia a RUT, RUN, cédula o pasaporte. La "
            "identificación completa reduce el riesgo de confundir a las "
            "personas obligadas."
        ),
        "recommendation": (
            "Individualizar a cada parte con nombre completo, documento de "
            "identidad, domicilio y correo de notificaciones."
        ),
        "legalBasis": (
            "Normas sobre individualización de las partes (verificar la norma "
            "aplicable)."
        ),
    },
]

def _fold(value: str) -> str:
    """Pasa a minúsculas y quita tildes conservando la longitud del texto."""
    output = []
    for character in value:
        if character.isascii():
            output.append(character.lower())
            continue
        decomposed = unicodedata.normalize("NFD", character)
        output.append((decomposed[0] if decomposed else character).lower())
    return "".join(output)


def _excerpt(text: str, start: int, end: int, radius: int = 110) -> str:
    left = max(0, start - radius)
    right = min(len(text), end + radius)
    snippet = re.sub(r"\s+", " ", text[left:right]).strip()
    if left > 0:
        snippet = f"…{snippet}"
    if right < len(text):
        snippet = f"{snippet}…"
    return snippet[:420]


def _detect_document_type(folded: str, filename: str = "") -> tuple[str, str]:
    """Devuelve (clave interna, etiqueta legible) del tipo de documento."""
    head = folded[:500]
    hint = _fold(filename)
    if "recurso de proteccion" in head:
        return "protection", "Recurso de protección"
    if "demanda" in head or "en lo principal" in head:
        return "demand", "Demanda"
    if "finiquito" in head:
        return "settlement", "Finiquito"
    if "carta" in head and "reclamo" in head:
        return "claim", "Carta de reclamo"
    if "poder" in head and (
        "notarial" in head or "mandato" in head or "otorga" in head
    ):
        return "power", "Poder"
    if "contrato de trabajo" in folded or (
        "contrato" in folded and ("trabajador" in folded or "empleador" in folded)
    ):
        return "employment", "Contrato de trabajo"
    if "contrato de arriendo" in folded or (
        "arriendo" in folded and "contrato" in folded
    ):
        return "lease", "Contrato de arriendo"
    if "contrato" in folded:
        return "contract", "Contrato"
    if "demanda" in folded:
        return "demand", "Demanda"
    if "poder" in folded and (
        "notarial" in folded or "mandato" in folded or "otorga" in folded
    ):
        return "power", "Poder"
    if "carta" in folded and "reclamo" in folded:
        return "claim", "Carta de reclamo"
    if "notificacion" in folded:
        return "notice", "Notificación"
    if "demanda" in hint:
        return "demand", "Demanda"
    if "finiquito" in hint:
        return "settlement", "Finiquito"
    if "poder" in hint:
        return "power", "Poder"
    if "contrato" in hint:
        return "contract", "Contrato"
    return "other", "Documento legal"


def _search_query(document_type: str, findings: list[dict]) -> str:
    focuses = {
        "employment": "contrato de trabajo, jornada, remuneración, término y derechos irrenunciables",
        "lease": "contrato de arriendo, garantía, reajuste, término y obligaciones de las partes",
        "contract": "contratos, cláusulas abusivas, obligaciones y término del acuerdo",
        "demand": "demanda, competencia, requisitos y plazos procesales",
        "protection": "recurso de protección, plazo y derechos constitucionales",
        "claim": "reclamo, protección al consumidor y respuesta del proveedor",
        "settlement": "finiquito, renuncia de derechos y prestaciones laborales",
        "power": "mandato, poder notarial y facultades del mandatario",
        "notice": "notificación, plazos y efectos jurídicos",
        "other": "normas chilenas aplicables al documento y derechos involucrados",
    }
    categories = " ".join(
        finding["category"]
        for finding in findings
        if finding["severity"] in ("high", "medium")
    )
    focus = focuses.get(document_type, focuses["other"])
    return f"Revisión de documento en Chile: {focus}. {categories}".strip()


def _is_excluded(rule: dict, folded: str, match: re.Match) -> bool:
    """Descarta coincidencias que en realidad son cláusulas protectoras."""
    patterns = rule.get("exclude") or []
    if not patterns:
        return False
    start = max(0, match.start() - 90)
    end = min(len(folded), match.end() + 60)
    window = folded[start:end]
    return any(re.search(pattern, window) for pattern in patterns)


def _build_finding(rule: dict, text: str, match: re.Match, index: int) -> dict:
    return {
        "id": f"f-{index}",
        "severity": rule["severity"],
        "category": rule["category"],
        "title": rule["title"],
        "excerpt": _excerpt(text, match.start(), match.end()),
        "explanation": rule["explanation"],
        "recommendation": rule["recommendation"],
        "legalBasis": rule["legalBasis"],
    }


def _type_specific_findings(
    text: str,
    folded: str,
    document_type: str,
    start_index: int,
) -> list[dict]:
    findings = []
    index = start_index

    def add(
        severity: str,
        category: str,
        title: str,
        explanation: str,
        recommendation: str,
        legal_basis: str,
    ):
        nonlocal index
        findings.append({
            "id": f"f-{index}",
            "severity": severity,
            "category": category,
            "title": title,
            "excerpt": "",
            "explanation": explanation,
            "recommendation": recommendation,
            "legalBasis": legal_basis,
        })
        index += 1

    if document_type in ("contract", "lease", "employment"):
        if not re.search(r"precio|renta|remuneracion|honorario|monto|sueldo", folded):
            add(
                "medium",
                "Contenido esencial",
                "No se advierte contraprestación o precio",
                "No se encontró una mención clara al precio, renta, remuneración u "
                "honorario. Sin ese dato no es posible evaluar el equilibrio del "
                "acuerdo.",
                "Incorporar el monto, la moneda, la forma y la oportunidad de pago.",
                "Requisitos del contrato y libertad contractual (verificar la norma aplicable).",
            )

    if document_type == "employment":
        if not re.search(r"jornada|horario|horas", folded):
            add(
                "medium",
                "Contenido esencial",
                "No se advierte jornada u horario",
                "El contrato no describe la jornada. La jornada es un elemento "
                "central para calcular remuneraciones, horas extraordinarias y "
                "descansos.",
                "Incorporar jornada diaria y semanal, distribución de días y "
                "reglas de horas extraordinarias.",
                "Normas laborales sobre jornada de trabajo (verificar la norma vigente).",
            )

        hour_matches = [
            match
            for match in re.finditer(r"(\d{2,3})\s*(?:horas|hrs)", folded)
            if int(match.group(1)) > 45
        ]
        if hour_matches:
            match = hour_matches[0]
            add(
                "high",
                "Jornada",
                "Jornada que supera el límite legal ordinario",
                "Se detectó una jornada de más de 45 horas semanales. Debe "
                "verificarse si corresponde a un régimen especial o si existen "
                "horas extraordinarias autorizadas y pagadas.",
                "Revisar la distribución semanal, el pago de horas extraordinarias "
                "y los límites legales aplicables.",
                "Normas laborales sobre jornada y horas extraordinarias (verificar la norma vigente).",
            )
            findings[-1]["excerpt"] = _excerpt(text, match.start(), match.end())

    if document_type == "demand":
        if not re.search(r"tribunal|juzgado|competencia", folded):
            add(
                "medium",
                "Requisitos procesales",
                "No se identifica el tribunal destinatario",
                "La demanda no menciona el tribunal o juzgado al que se dirige. "
                "Ese dato es necesario para revisar la competencia y el "
                "procedimiento aplicable.",
                "Indicar el tribunal competente y revisar los requisitos formales "
                "de la presentación.",
                "Normas procesales sobre competencia y presentación de la demanda (verificar la norma aplicable).",
            )
        if not re.search(r"petitorio|solicita|pido|se tenga por", folded):
            add(
                "medium",
                "Requisitos procesales",
                "No se advierte un petitorio claro",
                "No se encontró una solicitud concreta al tribunal. Sin petitorio "
                "la pretensión puede quedar indeterminada.",
                "Redactar un petitorio específico, con las prestaciones que se "
                "solicitan y su fundamento.",
                "Normas procesales sobre contenido de la demanda (verificar la norma aplicable).",
            )

    if document_type == "claim":
        if not re.search(r"respuesta|plazo|dias|días", folded):
            add(
                "low",
                "Seguimiento",
                "No se advierte plazo para la respuesta",
                "La carta no fija un plazo para recibir respuesta. Eso dificulta "
                "hacer seguimiento y acreditar la fecha del reclamo.",
                "Incorporar una fecha de envío, un plazo razonable de respuesta y "
                "un medio de contacto para recibirla.",
                "Normas sobre reclamos y protección al consumidor (verificar la norma aplicable).",
            )

    return findings


def analyze_legal_document(text: str, filename: str = "documento") -> dict:
    """Analiza un documento y devuelve hallazgos estructurados y próximos pasos.

    No invoca modelos ni servicios externos. La misma entrada produce siempre
    la misma salida.
    """
    normalized = re.sub(r"\r\n?", "\n", text or "").strip()
    folded = _fold(normalized)
    document_key, document_type = _detect_document_type(folded, filename)

    findings = []
    for rule in _RULES:
        for pattern in rule["patterns"]:
            match = re.search(pattern, folded)
            if not match:
                continue
            if _is_excluded(rule, folded, match):
                continue
            findings.append(_build_finding(rule, normalized, match, len(findings) + 1))
            break

    for check in _MISSING_CHECKS:
        if re.search(check["pattern"], folded):
            continue
        findings.append({
            "id": f"f-{len(findings) + 1}",
            "severity": check["severity"],
            "category": check["category"],
            "title": check["title"],
            "excerpt": "",
            "explanation": check["explanation"],
            "recommendation": check["recommendation"],
            "legalBasis": check["legalBasis"],
        })

    findings.extend(
        _type_specific_findings(
            normalized,
            folded,
            document_key,
            len(findings) + 1,
        )
    )

    severity_order = {"high": 0, "medium": 1, "low": 2}
    findings.sort(key=lambda finding: severity_order[finding["severity"]])
    for index, finding in enumerate(findings, start=1):
        finding["id"] = f"f-{index}"

    counts = {
        severity: sum(1 for finding in findings if finding["severity"] == severity)
        for severity in ("high", "medium", "low")
    }

    if findings:
        summary = (
            f"El documento se identificó como **{document_type}**. "
            f"La revisión automatizada encontró {len(findings)} "
            f"{'punto' if len(findings) == 1 else 'puntos'} para revisar: "
            f"{counts['high']} de prioridad alta, {counts['medium']} de "
            f"prioridad media y {counts['low']} de prioridad baja. "
        )
        highlights = [
            finding["title"]
            for finding in findings
            if finding["severity"] == "high"
        ][:3]
        if highlights:
            summary += "Los principales son: " + "; ".join(highlights) + ". "
        summary += (
            "Estos hallazgos son señales de alerta, no conclusiones jurídicas "
            "definitivas."
        )
    else:
        summary = (
            f"El documento se identificó como **{document_type}**. No se "
            "detectaron señales de alerta en la revisión automatizada. Esto no "
            "certifica su validez ni reemplaza la revisión de un profesional."
        )

    next_steps = []
    if counts["high"]:
        next_steps.append(
            "Revisar con un profesional las cláusulas de prioridad alta antes "
            "de firmar o ejecutar el documento."
        )
    if any(
        finding["title"] == "Campos pendientes de completar" for finding in findings
    ):
        next_steps.append("Completar los campos pendientes y eliminar los marcadores de borrador.")
    if any(finding["title"].startswith("No se advierte fórmula de firma") for finding in findings):
        next_steps.append("Incorporar fecha, identificación y firma de todas las partes.")
    next_steps.extend([
        "Verificar la vigencia de las normas citadas en la fuente oficial (BCN/LeyChile).",
        "Guardar una copia firmada y los antecedentes que respalden el acuerdo.",
        "Consultar a un abogado o a una clínica jurídica antes de tomar una decisión irreversible.",
    ])

    return {
        "document_type": document_type,
        "document_key": document_key,
        "summary": summary,
        "findings": findings,
        "next_steps": next_steps[:6],
        "search_query": _search_query(document_key, findings),
        "counts": counts,
        "characters": len(normalized),
    }


def build_review_report(
    document_name: str,
    analysis: dict,
    sources: list[dict] | None = None,
) -> str:
    """Construye un informe Markdown determinista a partir de los hallazgos."""
    sources = sources or []
    lines = [
        f"# Revisión de documento: {document_name}",
        "",
        f"**Tipo detectado:** {analysis['document_type']}",
        f"**Extensión analizada:** {analysis.get('characters', 0):,} caracteres".replace(",", "."),
        "",
        "## Resumen",
        "",
        analysis["summary"],
        "",
        "## Hallazgos",
        "",
    ]

    if not analysis["findings"]:
        lines.extend([
            "No se detectaron señales de alerta con las reglas automáticas.",
            "",
        ])
    else:
        labels = {"high": "Alta", "medium": "Media", "low": "Baja"}
        for index, finding in enumerate(analysis["findings"], start=1):
            lines.extend([
                f"### {index}. [{labels.get(finding['severity'], finding['severity'])}] {finding['title']}",
                "",
                f"**Categoría:** {finding['category']}",
                "",
            ])
            if finding.get("excerpt"):
                lines.extend([
                    f"> {finding['excerpt']}",
                    "",
                ])
            lines.extend([
                f"**Por qué importa:** {finding['explanation']}",
                "",
                f"**Recomendación:** {finding['recommendation']}",
                "",
                f"**Base jurídica a verificar:** {finding['legalBasis']}",
                "",
            ])

    lines.extend(["## Próximos pasos", ""])
    for index, step in enumerate(analysis["next_steps"], start=1):
        lines.append(f"{index}. {step}")
    lines.append("")

    if sources:
        lines.extend(["## Fuentes legales recuperadas", ""])
        for index, source in enumerate(sources, start=1):
            page = f", pág. {source['page']}" if source.get("page") else ""
            article = f", Art. {source['article']}" if source.get("article") else ""
            status = source.get("statusLabel") or "vigencia no registrada"
            lines.append(
                f"{index}. **{source.get('document', 'Documento')}**{article}{page} · {status}"
            )
            if source.get("url"):
                lines.append(f"   Fuente oficial: {source['url']}")
            if source.get("excerpt"):
                lines.append(f"   > {source['excerpt'][:240]}")
        lines.append("")

    lines.extend([
        "## Advertencia",
        "",
        "Revisión generada automáticamente. No constituye asesoría jurídica ni "
        "certifica la validez del documento. La vigencia de las normas debe "
        "verificarse en la fuente oficial (BCN/LeyChile) y toda decisión "
        "irreversible debería contar con revisión profesional.",
        "",
    ])

    return "\n".join(lines)
