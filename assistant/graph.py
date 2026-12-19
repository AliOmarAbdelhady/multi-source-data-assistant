"""LangGraph routing and the bounded evidence-correction loop."""

from langgraph.graph import END, START, StateGraph

from assistant import config, prompts
from assistant.agents import generator, intent, judge
from assistant.llm import LLM
from assistant.state import Attempt, State
from assistant.tools import rag_tool, sql_tool


def next_step(state: State) -> str:
    verdict = state["verdict"]
    if verdict.decision == "Approved":
        return "finish"
    if state["attempt"] >= config.MAX_ATTEMPTS:
        return "finish_unverified"
    return {"retrieval": "retrieve", "sql": "query_sql", "answer": "generate"}[verdict.retry_target]


def finish_unverified(state: State) -> dict:
    best = max(reversed(state["history"]), key=lambda entry: entry["verdict"].score)
    notice = f"Note: this answer could not be fully verified after {config.MAX_ATTEMPTS} attempts."
    return {"verified": False, "final_answer": f"{best['answer']}\n\n{notice}"}


def build_graph(llm: LLM):
    def classify(state: State) -> dict:
        result = intent.classify(llm, state["question"])
        return {"intent": result.intent, "attempt": 0, "history": [], "sql": None}

    def retrieve(state: State) -> dict:
        query = state["question"]
        steps = config.TOP_K_STEPS
        limit = steps[0]
        if verdict := state.get("verdict"):
            query = rag_tool.rewrite_query(llm, query, state["search_query"], verdict.feedback)
            limit = steps[steps.index(state["top_k"]) + 1]
        return {"search_query": query, "top_k": limit, "evidence": rag_tool.retrieve(query, limit)}

    def query_sql(state: State) -> dict:
        verdict = state.get("verdict")
        result = sql_tool.query_sql(llm, state["question"], state.get("evidence"),
                                    verdict.feedback if verdict else "")
        return {"sql": result["sql"], "evidence": result}

    def generate(state: State) -> dict:
        return {"answer": generator.generate(llm, state), "attempt": state["attempt"] + 1}

    def review(state: State) -> dict:
        verdict = judge.judge(llm, state)
        entry = Attempt(
            answer=state["answer"], evidence=state["evidence"], verdict=verdict,
            search_query=state.get("search_query"), sql=state["sql"],
        )
        return {"verdict": verdict, "history": [*state["history"], entry]}

    graph = StateGraph(State)
    graph.add_node("classify", classify)
    graph.add_node("retrieve", retrieve)
    graph.add_node("query_sql", query_sql)
    graph.add_node("generate", generate)
    graph.add_node("judge", review)
    graph.add_node("decline", lambda state: {"final_answer": prompts.DECLINE, "verified": None})
    graph.add_node("finish", lambda state: {"final_answer": state["answer"], "verified": True})
    graph.add_node("finish_unverified", finish_unverified)
    graph.add_edge(START, "classify")
    graph.add_conditional_edges("classify", lambda state: state["intent"],
                                {"RAG": "retrieve", "SQL": "query_sql", "OUT_OF_SCOPE": "decline"})
    for tool in ("retrieve", "query_sql"):
        graph.add_edge(tool, "generate")
    graph.add_edge("generate", "judge")
    graph.add_conditional_edges("judge", next_step)
    for end in ("decline", "finish", "finish_unverified"):
        graph.add_edge(end, END)
    return graph.compile()
