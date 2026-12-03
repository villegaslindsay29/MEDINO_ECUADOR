"""Import hospital permits from ACESS (Python 3, standard library only).

Run from repository root: python scripts/import-hospitals.py
The snapshot is historical evidence, not a live operational-status registry.
"""
import csv
import hashlib
import io
import json
import re
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path

API = 'https://www.datosabiertos.gob.ec/api/3/action/package_show?id=permisos-de-funcionamiento'


def download(url):
    with urllib.request.urlopen(url, timeout=90) as response:
        return response.read()


def normalized(value):
    return ''.join(c for c in unicodedata.normalize('NFD', value.upper()) if not unicodedata.combining(c)).strip()


def parse_date(value):
    value = value.strip()
    for fmt in ('%Y/%m/%d', '%Y-%m-%d', '%d/%m/%Y', '%d-%m-%Y', '%Y-%m-%d %H:%M:%S'):
        try:
            return datetime.strptime(value, fmt).date().isoformat()
        except ValueError:
            pass
    if re.fullmatch(r'\d{5}(?:\.0)?', value):
        return (date(1899, 12, 30) + timedelta(days=int(float(value)))).isoformat()
    raise ValueError(f'Unrecognized date: {value!r}')


def meaningful_name(value):
    value = ' '.join(value.split())
    return value if len(value) >= 3 and re.search(r'[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]', value) else ''


def read_resource(resource):
    raw = download(resource['url'])
    try:
        text = raw.decode('utf-8-sig')
    except UnicodeDecodeError:
        text = raw.decode('cp1252')
    reader = csv.DictReader(io.StringIO(text), delimiter=';')
    reader.fieldnames = [normalized(k).lstrip('\ufeff') for k in (reader.fieldnames or [])]
    required = {'UNICODIGO', 'INSTITUCION', 'NOMBRECOMERCIAL', 'TIPO_ESTABLECIMIENTO', 'CATEGORIA', 'PROVINCIA', 'CANTON', 'NUMERO_PERMISO'}
    if not required.issubset(reader.fieldnames or []):
        raise ValueError(f"Unexpected schema: {resource['name']}: {reader.fieldnames}")
    hospitals = []
    for row in reader:
        row = {k: (v or '').strip() for k, v in row.items() if k}
        establishment_type = normalized(row['TIPO_ESTABLECIMIENTO'])
        # Ambulances reference a hospital by name but are mobile services, not hospital buildings.
        if 'AMBULANCIA' in establishment_type or not re.search(r'\bHOSPITAL\b', establishment_type):
            continue
        sector = normalized(row['CATEGORIA'])
        if sector not in ('PUBLICO', 'PRIVADO'):
            raise ValueError(f'Unknown category: {sector}')
        issued_key = next(k for k in row if k.startswith('FECHAEMISION'))
        expiry_key = next(k for k in row if k.startswith('FECHA_VIGENCIA'))
        commercial = meaningful_name(row['NOMBRECOMERCIAL'])
        legal = meaningful_name(row.get('RAZONSOCIAL', ''))
        name = commercial or legal
        name_source = 'nombre comercial' if commercial else 'razón social' if legal else 'tipo de establecimiento'
        if not name:
            name = ' · '.join(part for part in (' '.join(row['TIPO_ESTABLECIMIENTO'].split()).title(), ' '.join(row['CANTON'].split()).title()) if part)
        if not all(row[k] for k in required - {'NOMBRECOMERCIAL', 'NUMERO_PERMISO', 'INSTITUCION'}):
            raise ValueError(f'Incomplete hospital in {resource["name"]}: {ascii(row)}')
        hospitals.append({
            'id': row['UNICODIGO'], 'nombre': name, 'nombreFuente': name_source,
            'institucion': row['INSTITUCION'], 'sector': 'publico' if sector == 'PUBLICO' else 'privado',
            'tipo': row['TIPO_ESTABLECIMIENTO'], 'provincia': row['PROVINCIA'], 'canton': row['CANTON'],
            'permiso': row['NUMERO_PERMISO'], 'emision': parse_date(row[issued_key]),
            'vigencia': parse_date(row[expiry_key]), 'recurso': resource['id'],
        })
    return hospitals, {'id': resource['id'], 'nombre': resource['name'], 'url': resource['url'],
                       'sha256': hashlib.sha256(raw).hexdigest(), 'hospitalRecords': len(hospitals)}


def main():
    package = json.loads(download(API))['result']
    if package['license_id'] != 'cc-by':
        raise ValueError('Review license before importing')
    resources = [r for r in package['resources'] if r['format'] == 'CSV' and re.search(r'_202[56]_\d', r['name'], re.I)]
    hospitals, sources = {}, []
    # Fail the entire import if any resource cannot be validated. Never silently lose coverage.
    with ThreadPoolExecutor(max_workers=4) as pool:
        for records, source in pool.map(read_resource, resources):
            sources.append(source)
            for record in records:
                previous = hospitals.get(record['id'])
                if previous is None or (record['emision'], record['permiso']) > (previous['emision'], previous['permiso']):
                    hospitals[record['id']] = record
    data = {'fuente': 'ACESS · Permisos de Funcionamiento', 'url': 'https://www.datosabiertos.gob.ec/dataset/permisos-de-funcionamiento',
            'licencia': 'CC BY 4.0', 'consultado': date.today().isoformat(), 'actualizacionFuente': package['metadata_modified'][:10],
            'cobertura': 'Permisos publicados de enero de 2025 a octubre de 2026. No es un censo completo ni confirma operación actual.',
            'recursos': sources, 'hospitales': sorted(hospitals.values(), key=lambda h: (normalized(h['canton']), normalized(h['nombre']), h['id']))}
    target = Path(__file__).resolve().parents[1] / 'frontend/data/hospitales.json'
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'hospitals': len(hospitals), 'resources': len(sources), 'provinces': len({h['provincia'] for h in hospitals.values()}),
                      'guayaquil': sum(h['canton'] == 'GUAYAQUIL' for h in hospitals.values())}))


if __name__ == '__main__':
    main()
