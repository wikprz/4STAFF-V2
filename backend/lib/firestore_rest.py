"""Minimal read-only Firestore + Firebase Auth REST client (service account from FIREBASE_SERVICE_ACCOUNT_JSON).
Used only by the one-off import (scripts/import_firebase.py); avoids firebase-admin's protobuf pin conflicts."""

import json
import os

import httpx
from google.auth.transport.requests import Request
from google.oauth2 import service_account

SCOPES = ["https://www.googleapis.com/auth/datastore", "https://www.googleapis.com/auth/cloud-platform"]


class FirestoreReader:
    def __init__(self) -> None:
        info = json.loads(os.environ["FIREBASE_SERVICE_ACCOUNT_JSON"])
        self.project = info["project_id"]
        self._creds = service_account.Credentials.from_service_account_info(info, scopes=SCOPES)
        self.base = f"https://firestore.googleapis.com/v1/projects/{self.project}/databases/(default)/documents"
        self.http = httpx.Client(timeout=60)

    def _headers(self) -> dict:
        if not self._creds.valid:
            self._creds.refresh(Request())
        return {"Authorization": f"Bearer {self._creds.token}"}

    def list_docs(self, path: str) -> list[dict]:
        """All documents of a collection path, decoded to {"_id", "_path", **fields}."""
        out, token = [], None
        while True:
            params = {"pageSize": 300, **({"pageToken": token} if token else {})}
            r = self.http.get(f"{self.base}/{path}", params=params, headers=self._headers())
            if r.status_code == 404:
                return out
            r.raise_for_status()
            data = r.json()
            for d in data.get("documents", []):
                out.append({"_id": d["name"].rsplit("/", 1)[1], "_path": d["name"].split("/documents/", 1)[1],
                            **{k: decode(v) for k, v in (d.get("fields") or {}).items()}})
            token = data.get("nextPageToken")
            if not token:
                return out

    def get_doc(self, path: str) -> dict | None:
        r = self.http.get(f"{self.base}/{path}", headers=self._headers())
        if r.status_code == 404:
            return None
        r.raise_for_status()
        d = r.json()
        return {k: decode(v) for k, v in (d.get("fields") or {}).items()}

    def collection_ids(self, doc_path: str) -> list[str]:
        r = self.http.post(f"{self.base}/{doc_path}:listCollectionIds", json={"pageSize": 100}, headers=self._headers())
        if r.status_code == 404:
            return []
        r.raise_for_status()
        return r.json().get("collectionIds", [])

    def missing_doc_ids(self, path: str) -> list[str]:
        """Ids of documents that only exist as parents of subcollections (e.g. users/{uid})."""
        ids, token = [], None
        while True:
            params = {"pageSize": 300, "showMissing": "true", **({"pageToken": token} if token else {})}
            r = self.http.get(f"{self.base}/{path}", params=params, headers=self._headers())
            if r.status_code == 404:
                return ids
            r.raise_for_status()
            data = r.json()
            ids += [d["name"].rsplit("/", 1)[1] for d in data.get("documents", [])]
            token = data.get("nextPageToken")
            if not token:
                return ids

    def auth_users(self) -> list[dict]:
        """Firebase Auth accounts: [{localId, email, emailVerified, displayName}]."""
        out, token = [], None
        while True:
            params = {"maxResults": 1000, **({"nextPageToken": token} if token else {})}
            r = self.http.get(f"https://identitytoolkit.googleapis.com/v1/projects/{self.project}/accounts:batchGet",
                              params=params, headers=self._headers())
            r.raise_for_status()
            data = r.json()
            out += data.get("users", [])
            token = data.get("nextPageToken")
            if not token or not data.get("users"):
                return out


def decode(v: dict):
    """Firestore REST typed value → plain Python."""
    if "nullValue" in v:
        return None
    for k in ("stringValue", "booleanValue", "timestampValue", "referenceValue", "bytesValue"):
        if k in v:
            return v[k]
    if "integerValue" in v:
        return int(v["integerValue"])
    if "doubleValue" in v:
        return float(v["doubleValue"])
    if "mapValue" in v:
        return {k: decode(x) for k, x in (v["mapValue"].get("fields") or {}).items()}
    if "arrayValue" in v:
        return [decode(x) for x in v["arrayValue"].get("values", [])]
    if "geoPointValue" in v:
        return v["geoPointValue"]
    return None
