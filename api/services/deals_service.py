"""
Zoho CRM — Deals Service
Operacoes completas: leitura, criacao, edicao, exclusao, bulk e mudanca de estagio.
"""

from __future__ import annotations

from infrastructure.zoho_client import ZohoClient

# Maximo de registros por requisicao (limite Zoho)
_MAX_PER_PAGE  = 200
_MAX_BULK_UPSERT = 100   # limite do endpoint de upsert em massa

# Campos retornados por padrao quando nenhum e especificado (API v7 exige fields)
_DEFAULT_FIELDS = [
    "id",
    "Deal_Name",
    "Stage",
    "Amount",
    "Closing_Date",
    "Account_Name",
    "Owner",
    "Created_Time",
    "Modified_Time",
    "Pipeline",
    "Probability",
    "Contact_Name",
    "Description",
]


class DealsService:
    """
    Servico de alto nivel para o modulo Deals do Zoho CRM.

    Uso basico:
        svc = DealsService()
        deals = svc.list_deals()
        deal  = svc.get_deal("123456789")
    """

    MODULE = "Deals"

    def __init__(self, client: ZohoClient | None = None):
        self._client = client or ZohoClient()

    # ------------------------------------------------------------------
    # LEITURA
    # ------------------------------------------------------------------

    def list_deals(
        self,
        fields: list[str] | None = None,
        sort_by: str = "Modified_Time",
        sort_order: str = "desc",
        page: int = 1,
        per_page: int = _MAX_PER_PAGE,
    ) -> list[dict]:
        """
        Lista deals com paginacao simples.

        Args:
            fields:     Lista de campos a retornar. None = todos.
            sort_by:    Campo de ordenacao.
            sort_order: 'asc' ou 'desc'.
            page:       Pagina (1-indexed).
            per_page:   Registros por pagina (max 200).

        Returns:
            Lista de dicts com os deals.
        """
        params = {
            "page":       page,
            "per_page":   min(per_page, _MAX_PER_PAGE),
            "sort_by":    sort_by,
            "sort_order": sort_order,
            "fields":     ",".join(fields or _DEFAULT_FIELDS),
        }

        data = self._client.get(self.MODULE, params=params)
        return data.get("data", [])

    def list_all_deals(
        self,
        fields: list[str] | None = None,
        sort_by: str = "Modified_Time",
        sort_order: str = "desc",
    ) -> list[dict]:
        """
        Itera automaticamente por todas as paginas e retorna todos os deals.
        Cuidado: pode ser lento para volumes grandes.
        """
        all_deals = []
        page = 1
        while True:
            batch = self.list_deals(
                fields=fields,
                sort_by=sort_by,
                sort_order=sort_order,
                page=page,
                per_page=_MAX_PER_PAGE,
            )
            if not batch:
                break
            all_deals.extend(batch)
            if len(batch) < _MAX_PER_PAGE:
                break
            page += 1
        return all_deals

    def get_deal(self, deal_id: str, fields: list[str] | None = None) -> dict:
        """
        Retorna um deal pelo ID.

        Args:
            deal_id: ID do deal no Zoho.
            fields:  Campos especificos (None = todos).

        Returns:
            Dict com os dados do deal.
        """
        params = {"fields": ",".join(fields or _DEFAULT_FIELDS)}
        data = self._client.get(f"{self.MODULE}/{deal_id}", params=params)
        records = data.get("data", [])
        if not records:
            raise ValueError(f"Deal nao encontrado: {deal_id}")
        return records[0]

    def search_deals(
        self,
        criteria: str | None = None,
        word: str | None = None,
        email: str | None = None,
        phone: str | None = None,
        page: int = 1,
        per_page: int = _MAX_PER_PAGE,
    ) -> list[dict]:
        """
        Busca deals por criterio COQL-like, palavra, email ou telefone.

        Exemplos de criteria:
            "(Stage:equals:Closed Won)"
            "((Stage:equals:Qualification) and (Amount:greater_than:10000))"

        Args:
            criteria: Expressao de filtro no formato Zoho.
            word:     Busca por palavra em campos de texto.
            email:    Busca por email.
            phone:    Busca por telefone.

        Returns:
            Lista de deals encontrados.
        """
        params: dict = {
            "page":     page,
            "per_page": min(per_page, _MAX_PER_PAGE),
        }
        if criteria:
            params["criteria"] = criteria
        if word:
            params["word"] = word
        if email:
            params["email"] = email
        if phone:
            params["phone"] = phone

        data = self._client.get(f"{self.MODULE}/search", params=params)
        return data.get("data", [])

    def get_stages(self) -> list[str]:
        """
        Retorna os estagios disponiveis no modulo Deals lendo os metadados do campo Stage.

        Returns:
            Lista de strings com os nomes dos estagios.
        """
        data = self._client.get(f"settings/fields?module={self.MODULE}")
        for field in data.get("fields", []):
            if field.get("api_name") == "Stage":
                pick_list = field.get("pick_list_values", [])
                return [item["display_value"] for item in pick_list]
        return []

    # ------------------------------------------------------------------
    # CRIACAO
    # ------------------------------------------------------------------

    def create_deal(self, deal_data: dict) -> dict:
        """
        Cria um unico deal.

        Args:
            deal_data: Dict com os campos do deal.
                       Campos obrigatorios minimos: 'Deal_Name', 'Stage'.

        Returns:
            Dict com o resultado (inclui 'id' do registro criado).

        Exemplo:
            svc.create_deal({
                "Deal_Name": "Contrato XPTO",
                "Stage":     "Qualification",
                "Amount":    50000,
                "Closing_Date": "2026-06-30",
            })
        """
        return self.create_deals_bulk([deal_data])

    def create_deals_bulk(self, deals: list[dict]) -> dict:
        """
        Cria ate 100 deals de uma vez.

        Args:
            deals: Lista de dicts com os campos de cada deal.

        Returns:
            Resposta completa da API com status por registro.
        """
        if not deals:
            raise ValueError("Lista de deals nao pode ser vazia.")
        if len(deals) > _MAX_BULK_UPSERT:
            raise ValueError(
                f"Maximo de {_MAX_BULK_UPSERT} deals por requisicao. "
                f"Recebido: {len(deals)}"
            )
        return self._client.post(self.MODULE, payload={"data": deals})

    # ------------------------------------------------------------------
    # ATUALIZACAO
    # ------------------------------------------------------------------

    def update_deal(self, deal_id: str, fields: dict) -> dict:
        """
        Atualiza campos de um deal especifico.

        Args:
            deal_id: ID do deal.
            fields:  Dict com os campos a atualizar.

        Returns:
            Resposta da API.

        Exemplo:
            svc.update_deal("123456", {"Amount": 75000, "Stage": "Proposal"})
        """
        return self.update_deals_bulk([{"id": deal_id, **fields}])

    def update_deals_bulk(self, deals: list[dict]) -> dict:
        """
        Atualiza ate 100 deals de uma vez.
        Cada item deve conter a chave 'id'.

        Args:
            deals: Lista de dicts. Cada um precisa de 'id' + campos a alterar.

        Returns:
            Resposta completa da API.

        Exemplo:
            svc.update_deals_bulk([
                {"id": "111", "Amount": 10000},
                {"id": "222", "Stage": "Closed Won"},
            ])
        """
        if not deals:
            raise ValueError("Lista de deals nao pode ser vazia.")
        if len(deals) > _MAX_BULK_UPSERT:
            raise ValueError(
                f"Maximo de {_MAX_BULK_UPSERT} deals por requisicao. "
                f"Recebido: {len(deals)}"
            )
        for i, d in enumerate(deals):
            if "id" not in d:
                raise ValueError(
                    f"Deal no indice {i} nao tem campo 'id'. "
                    "Todos os registros devem ter 'id' para atualizacao."
                )
        return self._client.put(self.MODULE, payload={"data": deals})

    # ------------------------------------------------------------------
    # MUDANCA DE ESTAGIO
    # ------------------------------------------------------------------

    def change_stage(self, deal_id: str, stage: str) -> dict:
        """
        Muda o estagio de um deal.

        Args:
            deal_id: ID do deal.
            stage:   Nome exato do estagio (ex: 'Closed Won', 'Proposal').

        Returns:
            Resposta da API.
        """
        return self.update_deal(deal_id, {"Stage": stage})

    def change_stage_bulk(self, deal_ids: list[str], stage: str) -> dict:
        """
        Muda o estagio de varios deals para o mesmo valor.

        Args:
            deal_ids: Lista de IDs dos deals.
            stage:    Estagio destino.

        Returns:
            Resposta da API.
        """
        if not deal_ids:
            raise ValueError("Lista de IDs nao pode ser vazia.")
        deals = [{"id": did, "Stage": stage} for did in deal_ids]
        return self.update_deals_bulk(deals)

    # ------------------------------------------------------------------
    # EXCLUSAO
    # ------------------------------------------------------------------

    def delete_deal(self, deal_id: str) -> dict:
        """
        Exclui um deal.

        Args:
            deal_id: ID do deal.

        Returns:
            Resposta da API (geralmente vazia em caso de sucesso).
        """
        return self._client.delete(f"{self.MODULE}/{deal_id}")

    def delete_deals_bulk(self, deal_ids: list[str]) -> dict:
        """
        Exclui ate 100 deals de uma vez.

        Args:
            deal_ids: Lista de IDs dos deals a excluir.

        Returns:
            Resposta completa da API com status por registro.
        """
        if not deal_ids:
            raise ValueError("Lista de IDs nao pode ser vazia.")
        if len(deal_ids) > _MAX_BULK_UPSERT:
            raise ValueError(
                f"Maximo de {_MAX_BULK_UPSERT} IDs por requisicao. "
                f"Recebido: {len(deal_ids)}"
            )
        ids_str = ",".join(deal_ids)
        return self._client.delete(self.MODULE, params={"ids": ids_str})

    # ------------------------------------------------------------------
    # UPSERT (criar ou atualizar)
    # ------------------------------------------------------------------

    def upsert_deals(
        self,
        deals: list[dict],
        duplicate_check_fields: list[str] | None = None,
    ) -> dict:
        """
        Upsert: cria o deal se nao existir, atualiza se ja existir.
        A verificacao de duplicata pode ser feita por campos customizados.

        Args:
            deals:                  Lista de deals (max 100).
            duplicate_check_fields: Campos usados para detectar duplicata.
                                    Ex: ["Deal_Name", "Account_Name"].

        Returns:
            Resposta completa da API.
        """
        if not deals:
            raise ValueError("Lista de deals nao pode ser vazia.")
        if len(deals) > _MAX_BULK_UPSERT:
            raise ValueError(
                f"Maximo de {_MAX_BULK_UPSERT} deals por requisicao."
            )
        payload: dict = {"data": deals}
        if duplicate_check_fields:
            payload["duplicate_check_fields"] = duplicate_check_fields
        return self._client.post(f"{self.MODULE}/upsert", payload=payload)

    # ------------------------------------------------------------------
    # UTILITARIOS
    # ------------------------------------------------------------------

    def get_fields(self) -> list[dict]:
        """
        Retorna a lista de campos disponiveis no modulo Deals.
        Util para descobrir nomes de campos da API.

        Returns:
            Lista de dicts com metadados de cada campo.
        """
        data = self._client.get(f"settings/fields?module={self.MODULE}")
        return data.get("fields", [])

    def get_field_names(self) -> list[str]:
        """
        Retorna apenas os nomes de API dos campos do modulo Deals.

        Returns:
            Lista de strings (api_name de cada campo).
        """
        return [f["api_name"] for f in self.get_fields()]
