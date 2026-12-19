"""Ask one NovaCart question or read questions until EOF."""

import argparse
import sys
from typing import TYPE_CHECKING

from assistant.llm import create_llm

if TYPE_CHECKING:
    from assistant.state import State


def print_trace(result: "State") -> None:
    """Show the evidence used on each attempt without printing rows or passages."""
    print(f"Intent: {result['intent']}")
    for number, entry in enumerate(result["history"], 1):
        verdict = entry["verdict"]
        print(f"Attempt {number}: {verdict.decision} {verdict.score}/10, retry={verdict.retry_target}")
        review = " ".join(verdict.evidence_review.split())
        print(f"  Evidence check: {review}")
        print(f"  evidence_sufficient: {verdict.evidence_sufficient}")
        feedback = verdict.feedback
        evidence = entry["evidence"]
        if isinstance(evidence, list):
            print(f"  Search: {entry['search_query']}")
            for hit in evidence:
                print(f"    {hit['document']} p. {hit['page']}  score={hit['score']:.4f}")
        else:
            print(f"  SQL: {entry['sql']}")
            print(f"  Rows: {evidence['row_count']}")
            if error := evidence["error"]:
                print(f"  Error: {error.splitlines()[0]}")
                feedback = feedback.removeprefix(f"Correct the SQL error: {error}. ")
        print(f"  Scores (/10): relevance {verdict.relevance}, correctness {verdict.correctness}, "
              f"completeness {verdict.completeness}, evidence support {verdict.evidence_support}")
        print(f"  Feedback: {feedback or 'None'}")
        for suggestion in verdict.suggestions:
            print(f"  Suggestion: {suggestion}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("question", nargs="?", help="NovaCart question (omit for interactive mode)")
    parser.add_argument("--trace", action="store_true", help="show evidence, Judge feedback and retries")
    args = parser.parse_args()
    try:
        llm = create_llm()
        from assistant.graph import build_graph

        graph = build_graph(llm)
        while True:
            question = args.question if args.question is not None else input("NovaCart> ")
            if not question.strip():
                return 0
            result = graph.invoke({"question": question})
            if args.trace:
                print_trace(result)
            print(result["final_answer"])
            if args.question is not None:
                return 0
    except (EOFError, KeyboardInterrupt):
        return 0
    except (RuntimeError, FileNotFoundError, ValueError) as error:
        print(f"Error: {str(error).splitlines()[0]}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
