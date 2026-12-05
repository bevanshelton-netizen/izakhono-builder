#!/usr/bin/env python3
import importlib.util, os, tempfile
from pathlib import Path
TMP=tempfile.TemporaryDirectory()
os.environ["IZAKHONO_LEDGER_DATA"]=TMP.name
spec=importlib.util.spec_from_file_location("ledger",Path(__file__).with_name("app.py"))
l=importlib.util.module_from_spec(spec); spec.loader.exec_module(l)
with l.db_connect() as db:
    l.create_account(db,"entity-a","cash","Cash","asset","ZAR")
    l.create_account(db,"entity-a","sales","Sales","income","ZAR")
    l.create_account(db,"entity-b","cash","Cash","asset","ZAR")
    tx,rows,replay=l.post_transaction(db,"entity-a","INV-1","Sale","ZAR",[
        {"account_code":"cash","side":"debit","amount":"399.00"},
        {"account_code":"sales","side":"credit","amount":"399.00"}
    ])
    assert replay is False
    assert len(rows)==2
    _,bal,deb,cred=l.account_balance_minor(db,"entity-a","cash")
    assert bal==39900 and deb==39900 and cred==0
    _,bal_b,_,_=l.account_balance_minor(db,"entity-b","cash")
    assert bal_b==0
    _,_,replay2=l.post_transaction(db,"entity-a","INV-1","Sale","ZAR",[
        {"account_code":"cash","side":"debit","amount":"399.00"},
        {"account_code":"sales","side":"credit","amount":"399.00"}
    ])
    assert replay2 is True
    l.create_account(db,"entity-a","other-income","Other income","income","ZAR")
    try:
        l.post_transaction(db,"entity-a","INV-1","Sale","ZAR",[
            {"account_code":"cash","side":"debit","amount":"399.00"},
            {"account_code":"other-income","side":"credit","amount":"399.00"}
        ])
        raise AssertionError("same reference with different postings accepted")
    except ValueError as exc:
        assert str(exc)=="idempotency_reference_conflict"
    try:
        l.post_transaction(db,"entity-a","INV-1","Sale changed","ZAR",[
            {"account_code":"cash","side":"debit","amount":"399.00"},
            {"account_code":"sales","side":"credit","amount":"399.00"}
        ])
        raise AssertionError("same reference with different description accepted")
    except ValueError as exc:
        assert str(exc)=="idempotency_reference_conflict"
    try:
        l.post_transaction(db,"entity-a","BAD-1","Bad","ZAR",[
            {"account_code":"cash","side":"debit","amount":"10.00"},
            {"account_code":"sales","side":"credit","amount":"9.00"}
        ])
        raise AssertionError("unbalanced transaction accepted")
    except ValueError as exc:
        assert str(exc)=="transaction_not_balanced"
    l.create_account(db,"entity-a","cash-jpy","JPY cash","asset","JPY")
    l.create_account(db,"entity-a","sales-jpy","JPY sales","income","JPY")
    jpy,_,_=l.post_transaction(db,"entity-a","JPY-1","JPY sale","JPY",[
        {"account_code":"cash-jpy","side":"debit","amount":"100"},
        {"account_code":"sales-jpy","side":"credit","amount":"100"}
    ])
    assert jpy["currency"]=="JPY"
    assert l.money_to_minor("100","JPY")==100
    assert l.money_to_minor("1.234","BHD")==1234
    try:
        l.money_to_minor("1.001","ZAR")
        raise AssertionError("unsupported ZAR precision accepted")
    except ValueError as exc:
        assert str(exc)=="amount_exceeds_currency_precision:2"
print("IZAKHONO_LEDGER_TEST=PASS")
TMP.cleanup()
